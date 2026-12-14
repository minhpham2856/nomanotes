import { ItemView, MarkdownRenderer, Modal, normalizePath, Notice, setIcon, TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { completeJson } from './ai';
import { analysisMarkdown, attemptMarkdown, questionsMarkdown, safeName, today } from './files';
import { analysisPrompt, assessPrompt, DIFFICULTIES, gradePrompt, ideasPrompt, questionsPrompt, SYSTEM, type Difficulty } from './prompts';
import { http } from './settings';
import {
	addDays, assess, DUE, hash, locate, markChoice, MAX_NOTE_CHARS, nextInterval, readGrades, readMarks, readQuestions, readUnits,
	sections, stripFrontmatter, type Assessment, type Attempt, type Grade, type Question, type Result,
} from './study';
import { badge, button, iconButton } from './ui';
import type NomanotesPlugin from './main';

export const STUDY_VIEW = 'nomanotes-study';
export type Mode = 'recall' | 'questions';

export class StudyView extends ItemView {
	path = '';
	private mode: Mode = 'recall';
	private busy = '';
	private source = '';
	private draft = '';
	private attempts: Attempt[] = [];
	private selected = -1;
	private segment = -1;
	private section = '';
	private cues = false;
	private checked = new Set<string>();
	private assisted = false;
	private missedRound: Grade[] | null = null;
	private session = '';
	private due = '';
	private resultsEl: HTMLElement | null = null;
	private navEl: HTMLElement | null = null;
	private cards: HTMLElement[] = [];
	private backdrop!: HTMLElement;
	private input!: HTMLTextAreaElement;
	private answers = new Map<string, number[] | string>();
	private results: Map<string, Result> | null = null;

	constructor(leaf: WorkspaceLeaf, private plugin: NomanotesPlugin) {
		super(leaf);
	}

	getViewType() {
		return STUDY_VIEW;
	}

	getDisplayText() {
		return this.file?.basename ?? 'Nomanotes';
	}

	getIcon() {
		return 'brain';
	}

	getState() {
		return { path: this.path, mode: this.mode };
	}

	async setState(state: { path?: string; mode?: Mode }, result: ViewStateResult) {
		const changed = state.path !== undefined && state.path !== this.path;
		if (changed) {
			const saved = this.plugin.data.recalls[state.path!];
			const live = saved?.session.split('/').pop()!.startsWith(today()) ? saved : undefined;
			Object.assign(this, { draft: '', attempts: live?.attempts ?? [], selected: (live?.attempts.length ?? 0) - 1, segment: -1, section: '', assisted: false, missedRound: null, session: live?.session ?? '', due: live?.due ?? '' });
			this.checked.clear();
			this.answers.clear();
			this.results = null;
		}
		this.path = state.path ?? this.path;
		this.mode = state.mode ?? this.mode;
		await super.setState(state, result);
		if (changed || !this.source) this.source = this.file ? stripFrontmatter(await this.app.vault.cachedRead(this.file)) : '';
		this.render();
	}

	async onOpen() {
		this.contentEl.addClass('nomanotes-view', 'nomanotes-study');
		this.render();
	}

	private get file(): TFile | null {
		const file = this.app.vault.getAbstractFileByPath(this.path);
		return file instanceof TFile ? file : null;
	}

	private async note(): Promise<{ file: TFile; text: string }> {
		const file = this.file;
		if (!file) throw new Error('Note not found.');
		const text = stripFrontmatter(await this.app.vault.read(file)).slice(0, MAX_NOTE_CHARS);
		if (!text) throw new Error('This note is empty.');
		return { file, text };
	}

	private async run(label: string, task: () => Promise<void>) {
		this.busy = label;
		this.render();
		try {
			await task();
		} catch (error) {
			new Notice('Nomanotes: ' + (error as Error).message);
		} finally {
			this.busy = '';
			this.render();
		}
	}

	private markdown(parent: HTMLElement, text: string, cls?: string) {
		void MarkdownRenderer.render(this.app, text, parent.createDiv({ cls: ['markdown-rendered', 'nomanotes-markdown', cls ?? ''] }), this.path, this);
	}

	private render() {
		const root = this.contentEl;
		root.empty();
		const file = this.file;
		this.resultsEl = null;
		this.navEl = null;
		const page = root.createDiv({ cls: 'nomanotes-page' });
		const head = page.createDiv({ cls: 'nomanotes-head' });
		head.createEl('h3', { text: file?.basename ?? 'Pick a note' });
		const tabs = head.createDiv({ cls: 'nomanotes-tabs' });
		for (const [mode, label] of [['recall', 'Recall'], ['questions', 'Questions']] as const) {
			button(tabs, label, () => this.setState({ mode }, { history: false }), this.mode === mode);
		}
		if (!file) return;
		if (this.busy) page.createDiv({ cls: 'nomanotes-card nomanotes-busy', text: this.busy });
		else if (this.mode === 'recall') this.renderRecall(page);
		else this.renderQuestions(page);
		this.app.workspace.requestSaveLayout();
	}

	private renderRecall(page: HTMLElement) {
		const layout = page.createDiv({ cls: 'nomanotes-recall-layout' });
		this.renderEditor(layout.createDiv({ cls: 'nomanotes-card nomanotes-editor' }));
		if (this.attempts.length) {
			this.resultsEl = layout.createDiv({ cls: 'nomanotes-results' });
			this.renderResults();
		}
	}

	private get attempt(): Attempt | undefined {
		return this.attempts[this.selected];
	}

	private scoped(text: string): string {
		return sections(text).find((s) => s.title === this.section)?.content ?? text;
	}

	private renderEditor(card: HTMLElement) {
		const { settings } = this.plugin.data;
		const top = card.createDiv({ cls: 'nomanotes-row' });
		const list = sections(this.source);
		if (list.length > 1) {
			const select = top.createEl('select', { cls: 'dropdown' });
			select.createEl('option', { text: 'Full note', value: '' });
			for (const s of list) select.createEl('option', { text: `${'  '.repeat(s.level - 1)}${s.title}`, value: s.title });
			select.value = this.section;
			select.addEventListener('change', () => {
				this.section = select.value;
				this.checked.clear();
				this.render();
			});
		}
		const target = top.createEl('label', { cls: 'nomanotes-toggle' });
		target.createSpan({ text: 'Target' });
		const input = target.createEl('input', { type: 'number', cls: 'nomanotes-target', attr: { min: '10', max: '100', step: '5' } });
		input.value = String(settings.threshold);
		input.addEventListener('change', async () => {
			settings.threshold = Math.min(100, Math.max(10, Number(input.value) || 80));
			await this.plugin.save();
			this.render();
		});
		target.createSpan({ text: '%' });
		const pill = top.createDiv({ cls: 'nomanotes-pill' });
		if (this.missedRound) {
			pill.setText(`Missed-ideas round · ${this.missedRound.length} ${this.missedRound.length === 1 ? 'idea' : 'ideas'} to recall`);
			button(top, 'Back to full recall', () => {
				this.missedRound = null;
				this.render();
			});
		} else pill.setText(`Attempt ${this.attempts.filter((a) => a.scope === 'full').length + 1}`);

		const tools = card.createDiv({ cls: 'nomanotes-row nomanotes-tools' });
		iconButton(tools, 'undo-2', 'Undo', () => this.edit('undo'));
		iconButton(tools, 'redo-2', 'Redo', () => this.edit('redo'));
		iconButton(tools, 'trash-2', 'Clear draft', () => {
			this.draft = '';
			this.render();
		});
		const last = this.attempts[this.attempts.length - 1];
		if (last) iconButton(tools, 'history', 'Restore previous draft', () => {
			this.draft = last.recall;
			this.assisted = true;
			this.render();
		});
		iconButton(tools, 'eye', 'Review notes', () => this.glance());
		const cue = iconButton(tools, 'list-tree', 'Outline cues', () => {
			this.cues = !this.cues;
			this.render();
		});
		cue.toggleClass('is-active', this.cues);
		const words = tools.createSpan({ cls: 'nomanotes-muted nomanotes-words' });
		button(tools, 'Check recall', () => this.checkRecall(), true).setAttr('aria-label', 'Ctrl+Enter');
		if (this.assisted) card.createDiv({ cls: 'nomanotes-muted', text: 'Notes opened or draft restored' });

		if (this.cues) {
			const parent = list.find((s) => s.title === this.section);
			const cues = sections(this.scoped(this.source)).filter((s) => s !== parent && s.title !== parent?.title && s.title !== this.file?.basename);
			const box = card.createDiv({ cls: 'nomanotes-cues' });
			if (!cues.length) box.createSpan({ cls: 'nomanotes-muted', text: 'No headings to use as cues' });
			for (const c of cues) {
				const chip = box.createEl('button', { cls: 'nomanotes-chip', text: c.title });
				chip.toggleClass('is-checked', this.checked.has(c.title));
				chip.addEventListener('click', () => {
					if (!this.checked.delete(c.title)) this.checked.add(c.title);
					chip.toggleClass('is-checked', this.checked.has(c.title));
				});
			}
		}

		const wrap = card.createDiv({ cls: 'nomanotes-editor-wrap' });
		this.backdrop = wrap.createDiv({ cls: 'nomanotes-backdrop' });
		const area = wrap.createEl('textarea', { cls: 'nomanotes-recall', attr: { placeholder: 'Write everything you remember' } });
		this.input = area;
		area.value = this.draft;
		const count = () => {
			const n = this.draft.trim() ? this.draft.trim().split(/\s+/).length : 0;
			words.setText(`${n} ${n === 1 ? 'word' : 'words'}`);
		};
		count();
		area.addEventListener('input', () => {
			this.draft = area.value;
			count();
			this.paint();
		});
		area.addEventListener('scroll', () => (this.backdrop.scrollTop = area.scrollTop));
		area.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
				event.preventDefault();
				void this.checkRecall();
			}
		});
		area.addEventListener('click', () => {
			const at = area.selectionStart;
			const hit = this.ranges().find((r) => at >= r.start && at <= r.end);
			if (!hit || hit.index === this.segment) return;
			this.segment = hit.index;
			this.paint();
			this.renderResults();
		});
		this.paint();
		window.setTimeout(() => area.focus(), 0);
	}

	private edit(command: 'undo' | 'redo') {
		this.input.focus();
		activeDocument.execCommand(command);
	}

	private ranges() {
		return this.attempt ? locate(this.draft, this.attempt.result.segments) : [];
	}

	private paint() {
		const el = this.backdrop;
		el.empty();
		let at = 0;
		for (const r of this.ranges()) {
			el.appendText(this.draft.slice(at, r.start));
			const accurate = this.attempt!.result.segments[r.index]!.accurate;
			el.createEl('mark', { text: this.draft.slice(r.start, r.end), cls: [accurate ? 'nomanotes-accurate' : 'nomanotes-needs-check', r.index === this.segment ? 'is-selected' : ''] });
			at = r.end;
		}
		el.appendText(this.draft.slice(at) + '\n');
		el.scrollTop = this.input.scrollTop;
	}

	private glance() {
		this.assisted = true;
		new GlanceModal(this, this.scoped(this.source), this.attempt?.result.glance ?? 30).open();
		this.render();
	}

	private async checkRecall() {
		const recall = this.draft;
		if (!recall.trim()) return void new Notice('Nomanotes: write your recall first');
		await this.run('Checking your recall…', async () => {
			const { file, text: full } = await this.note();
			const text = this.scoped(full);
			const { settings, ideas } = this.plugin.data;
			const key = this.section ? `${file.path}#${this.section}` : file.path;
			let units = ideas[key]?.hash === hash(text) ? ideas[key]!.units : [];
			if (!units.length) {
				units = readUnits(await completeJson(http, settings, SYSTEM, ideasPrompt(text, file.basename)));
				if (!units.length) throw new Error('No ideas found in this note.');
				ideas[key] = { hash: hash(text), units };
				await this.plugin.save();
			}
			const scope = this.missedRound ? 'missed' : 'full';
			const target = this.missedRound?.map((g) => g.unit) ?? units;
			const grades = readGrades(await completeJson(http, settings, SYSTEM, assessPrompt(target, recall)), target, recall);
			const result = assess(grades, recall);
			if (scope === 'full' && !this.section) {
				await this.app.fileManager.processFrontMatter(file, (fm) => {
					const interval = nextInterval(Number(fm['nomanotes-interval']) || 0, result.score);
					this.due = addDays(new Date(), interval);
					fm[DUE] = this.due;
					fm['nomanotes-interval'] = interval;
					fm['nomanotes-recalls'] = (Number(fm['nomanotes-recalls']) || 0) + 1;
					fm['nomanotes-coverage'] = result.score;
				});
			}
			const { path, number } = await this.saveAttempt(file, recall, result, scope);
			this.attempts.push({ number, scope, recall, grades, result, path });
			this.plugin.data.recalls[file.path] = { session: this.session, due: this.due, attempts: this.attempts };
			await this.plugin.save();
			this.selected = this.attempts.length - 1;
			this.segment = -1;
			this.missedRound = null;
			this.assisted = false;
		});
	}

	private async saveAttempt(file: TFile, recall: string, result: Assessment, scope: Attempt['scope']) {
		const { vault, metadataCache } = this.app;
		if (!this.session) {
			const base = normalizePath(`${this.plugin.dir('Recalls')}/${safeName(file.basename)}`);
			let n = 1;
			while (vault.getAbstractFileByPath(`${base}/${today()}-session-${n}`)) n++;
			this.session = `${base}/${today()}-session-${n}`;
		}
		await this.plugin.folder(this.session);
		let number = this.attempts.length + 1;
		while (vault.getAbstractFileByPath(`${this.session}/attempt-${number}.md`)) number++;
		const path = `${this.session}/attempt-${number}.md`;
		await vault.create(path, attemptMarkdown({
			source: metadataCache.fileToLinktext(file, path),
			session: this.session.split('/').pop()!,
			number,
			scope,
			recall,
			result,
			threshold: this.plugin.data.settings.threshold,
			created: new Date().toISOString(),
		}));
		return { path, number };
	}

	private renderResults() {
		const el = this.resultsEl;
		const a = this.attempt;
		if (!el || !a) return;
		const top = el.scrollTop;
		el.empty();
		const threshold = this.plugin.data.settings.threshold;
		const r = a.result;
		const passed = r.score >= threshold;
		const card = el.createDiv({ cls: 'nomanotes-card' });
		const head = card.createDiv({ cls: 'nomanotes-row' });
		head.createEl('h4', { text: 'Attempt results' });
		const nav = head.createDiv({ cls: 'nomanotes-row nomanotes-nav' });
		const go = (i: number) => {
			this.selected = i;
			this.segment = -1;
			this.paint();
			this.renderResults();
		};
		iconButton(nav, 'chevron-left', 'Previous attempt', () => this.selected > 0 && go(this.selected - 1));
		nav.createSpan({ cls: 'nomanotes-muted', text: `${this.selected + 1} / ${this.attempts.length}` });
		iconButton(nav, 'chevron-right', 'Next attempt', () => this.selected < this.attempts.length - 1 && go(this.selected + 1));
		const score = card.createDiv({ cls: 'nomanotes-row' });
		score.createDiv({ cls: `nomanotes-pill ${passed ? 'is-accurate' : 'is-needs-check'}`, text: `Weighted idea coverage: ${r.score}%` });
		score.createSpan({ cls: 'nomanotes-muted', text: `${a.scope === 'missed' ? 'Missed-ideas round · ' : ''}Attempt ${a.number} · ${r.recalled}/${r.total} ideas` });
		const reached = this.attempts.find((x) => x.scope === 'full' && x.result.score >= threshold);
		const banner = card.createDiv({ cls: `nomanotes-nested nomanotes-banner ${passed ? 'is-accurate' : 'is-needs-check'}` });
		setIcon(banner.createSpan(), passed ? 'trophy' : 'target');
		banner.createSpan({ text: passed ? `Target reached · ${threshold}%` : reached ? `Target reached on attempt ${reached.number} · this one is ${threshold - r.score}% below` : `${threshold - r.score}% below the ${threshold}% target` });
		const actions = card.createDiv({ cls: 'nomanotes-row' });
		button(actions, 'Next attempt (closed-book)', () => {
			this.draft = '';
			this.segment = -1;
			this.missedRound = null;
			this.render();
		}, true);
		const missed = a.grades.filter((g) => g.verdict !== 'covered');
		if (missed.length) button(actions, `Re-recall missed ideas (${missed.length})`, () => {
			this.missedRound = missed;
			this.draft = '';
			this.segment = -1;
			this.render();
		});
		button(actions, 'Analysis', () => this.analysis());
		button(actions, 'Open attempt', () => this.app.workspace.openLinkText(a.path, '', 'tab'));
		if (this.due) card.createDiv({ cls: 'nomanotes-muted', text: `Next recall ${this.due}` });

		const hl = el.createDiv({ cls: 'nomanotes-card' });
		const legend = hl.createDiv({ cls: 'nomanotes-row nomanotes-legend' });
		const accurate = r.segments.filter((s) => s.accurate).length;
		this.tag(legend, true, `Accurate ${accurate}`);
		this.tag(legend, false, `Needs checking ${r.segments.length - accurate}`);
		const seg = r.segments[this.segment];
		if (seg) {
			const box = hl.createDiv({ cls: `nomanotes-nested nomanotes-selected ${seg.accurate ? 'is-accurate' : 'is-needs-check'}` });
			const row = box.createDiv({ cls: 'nomanotes-row' });
			this.tag(row, seg.accurate, seg.accurate ? 'Accurate' : 'Needs check');
			iconButton(row, 'x', 'Dismiss', () => {
				this.segment = -1;
				this.paint();
				this.renderResults();
			});
			box.createEl('blockquote', { text: `“${seg.text}”` });
			if (seg.explanation) box.createDiv({ text: seg.explanation });
		} else hl.createDiv({ cls: 'nomanotes-muted', text: 'Select a highlighted phrase in your recall to see why.' });
		const unplaced = r.segments.length - this.ranges().length;
		if (unplaced && this.draft.trim()) hl.createDiv({ cls: 'nomanotes-muted', text: `${unplaced} highlighted ${unplaced === 1 ? 'phrase no longer matches' : 'phrases no longer match'} your draft.` });
		const grid = hl.createDiv({ cls: 'nomanotes-concepts' });
		this.concepts(grid, true, a.grades.filter((g) => g.verdict === 'covered'));
		this.concepts(grid, false, missed);
		if (r.guidance) {
			const guide = hl.createDiv({ cls: 'nomanotes-nested' });
			guide.createDiv({ cls: 'nomanotes-statement', text: 'Guidance' });
			guide.createDiv({ text: r.guidance });
		}
		this.trajectory(el, threshold);
		el.scrollTop = top;
	}

	private tag(parent: HTMLElement, accurate: boolean, text: string) {
		const el = parent.createSpan({ cls: `nomanotes-badge ${accurate ? 'is-accurate' : 'is-needs-check'}` });
		setIcon(el.createSpan(), accurate ? 'check-circle' : 'alert-circle');
		el.createSpan({ text });
	}

	private concepts(parent: HTMLElement, accurate: boolean, grades: Grade[]) {
		const box = parent.createDiv({ cls: `nomanotes-nested nomanotes-concept ${accurate ? 'is-accurate' : 'is-needs-check'}` });
		this.tag(box, accurate, `${accurate ? 'Accurate Concepts' : 'Missing / Needs Check'} (${grades.length})`);
		if (!grades.length) box.createDiv({ cls: 'nomanotes-muted', text: accurate ? 'Nothing recalled accurately yet.' : 'Nothing missing.' });
		for (const g of grades) {
			const item = box.createDiv({ cls: 'nomanotes-point' });
			const row = item.createDiv({ cls: 'nomanotes-statement', text: g.unit.statement });
			if (!accurate) badge(row, g.verdict);
			if (g.reason) item.createDiv({ cls: 'nomanotes-muted', text: g.reason });
		}
	}

	private trajectory(parent: HTMLElement, threshold: number) {
		const full = this.attempts.filter((a) => a.scope === 'full');
		if (!full.length) return;
		const scores = full.map((a) => a.result.score);
		const last = scores[scores.length - 1]!;
		const card = parent.createDiv({ cls: 'nomanotes-card' });
		card.createEl('h4', { text: 'Progress trajectory' });
		const stats = card.createDiv({ cls: 'nomanotes-stats' });
		for (const [label, value] of [
			['Current accuracy', `${last}%`],
			['Improvement', `${last - scores[0]! >= 0 ? '+' : ''}${last - scores[0]!}%`],
			['Attempts', String(full.length)],
			['Target status', last >= threshold ? 'Reached' : `${threshold - last}% to go`],
		]) {
			const stat = stats.createDiv({ cls: 'nomanotes-nested' });
			stat.createDiv({ cls: 'nomanotes-muted', text: label });
			stat.createDiv({ cls: 'nomanotes-statement', text: value });
		}
		const w = 300, h = 120, pad = 12;
		const x = (i: number) => pad + (full.length > 1 ? (i * (w - 2 * pad)) / (full.length - 1) : (w - 2 * pad) / 2);
		const y = (v: number) => h - pad - (v / 100) * (h - 2 * pad);
		const svg = card.createSvg('svg', { cls: 'nomanotes-chart', attr: { viewBox: `0 0 ${w} ${h}` } });
		svg.createSvg('line', { cls: 'nomanotes-chart-target', attr: { x1: pad, x2: w - pad, y1: y(threshold), y2: y(threshold) } });
		svg.createSvg('polyline', { cls: 'nomanotes-chart-line', attr: { points: scores.map((v, i) => `${x(i)},${y(v)}`).join(' ') } });
		full.forEach((a, i) => {
			const dot = svg.createSvg('circle', { cls: ['nomanotes-chart-dot', a === this.attempt ? 'is-selected' : ''], attr: { cx: x(i), cy: y(a.result.score), r: 5 } });
			dot.createSvg('title').textContent = `Attempt ${a.number}: ${a.result.score}%`;
			dot.addEventListener('click', () => {
				this.selected = this.attempts.indexOf(a);
				this.segment = -1;
				this.paint();
				this.renderResults();
			});
		});
	}

	private async analysis() {
		const full = this.attempts.filter((a) => a.scope === 'full');
		if (!full.length) return void new Notice('Nomanotes: finish a full attempt first');
		await this.run('Writing your analysis…', async () => {
			const { file, text } = await this.note();
			const { settings } = this.plugin.data;
			const log = full.map((a) => `Attempt ${a.number} (${a.result.score}%):\n${a.recall}\nMissed or wrong: ${a.grades.filter((g) => g.verdict !== 'covered').map((g) => g.unit.statement).join(' | ') || 'none'}`).join('\n\n');
			const raw = await completeJson(http, settings, SYSTEM, analysisPrompt(this.scoped(text), log, settings.threshold));
			const path = `${this.session}/analysis.md`;
			const md = analysisMarkdown(raw, this.app.metadataCache.fileToLinktext(file, path), full.map((a) => a.result.score), settings.threshold);
			await this.plugin.write(path, md);
			new AnalysisModal(this, md, path).open();
		});
	}

	private renderQuestions(page: HTMLElement) {
		const set = this.plugin.data.questions[this.path];
		if (!set?.questions.length) return this.renderSetup(page);
		const layout = page.createDiv({ cls: 'nomanotes-recall-layout' });
		const list = layout.createDiv({ cls: 'nomanotes-list' });
		this.cards = set.questions.map((q, index) => this.renderQuestion(list, q, index));
		this.navEl = layout.createDiv({ cls: 'nomanotes-results nomanotes-side' });
		this.renderNav();
	}

	private renderNav() {
		const el = this.navEl;
		const qs = this.plugin.data.questions[this.path]?.questions;
		if (!el || !qs) return;
		el.empty();
		const done = (q: Question) => {
			const a = this.answers.get(q.id);
			return Array.isArray(a) ? a.length > 0 : !!a?.trim();
		};
		const count = this.results ? [...this.results.values()].filter((r) => r.mark === 'got_it').length : qs.filter(done).length;
		const card = el.createDiv({ cls: 'nomanotes-card' });
		const head = card.createDiv({ cls: 'nomanotes-row' });
		head.createEl('h4', { text: 'Progress' });
		head.createSpan({ cls: 'nomanotes-muted', text: `${count} of ${qs.length} ${this.results ? 'correct' : 'answered'}` });
		card.createDiv({ cls: 'nomanotes-bar' }).createDiv().setCssStyles({ width: `${Math.round((count / qs.length) * 100)}%` });
		const grid = card.createDiv({ cls: 'nomanotes-dots' });
		qs.forEach((q, i) => {
			const mark = this.results?.get(q.id)?.mark;
			grid.createEl('button', { text: String(i + 1), cls: mark ? `is-${mark}` : done(q) ? 'is-answered' : '' })
				.addEventListener('click', () => this.cards[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
		});
		const row = card.createDiv({ cls: 'nomanotes-row' });
		button(row, 'New set', () => {
			delete this.plugin.data.questions[this.path];
			this.answers.clear();
			this.results = null;
			this.render();
		});
		if (this.results) button(row, 'Try again', () => {
			this.answers.clear();
			this.results = null;
			this.render();
		}, true);
		else button(row, 'Check answers', () => this.checkAnswers(qs), true);
	}

	private renderSetup(page: HTMLElement) {
		const { settings } = this.plugin.data;
		const card = page.createDiv({ cls: 'nomanotes-card nomanotes-row' });
		const count = card.createEl('select', { cls: 'dropdown' });
		for (const n of [3, 5, 10, 15]) count.createEl('option', { text: `${n} questions`, value: String(n) });
		count.value = String(settings.questionCount);
		const level = card.createEl('select', { cls: 'dropdown' });
		for (const d of Object.keys(DIFFICULTIES)) level.createEl('option', { text: d[0]!.toUpperCase() + d.slice(1), value: d });
		level.value = settings.difficulty;
		button(card, 'Generate', async () => {
			settings.questionCount = Number(count.value);
			settings.difficulty = level.value as Difficulty;
			await this.generate();
		}, true);
	}

	private async generate() {
		await this.run('Writing questions…', async () => {
			const { file, text } = await this.note();
			const { settings, questions } = this.plugin.data;
			const raw = await completeJson(http, settings, SYSTEM, questionsPrompt(text, file.basename, settings.questionCount, settings.difficulty, []));
			const list = readQuestions(raw);
			if (!list.length) throw new Error('No usable questions came back. Try again.');
			const base = `${this.plugin.dir('Questions')}/${safeName(file.basename)}/${today()}-set-`;
			let n = 1;
			while (this.app.vault.getAbstractFileByPath(`${base}${n}.md`)) n++;
			questions[file.path] = { hash: hash(text), questions: list, path: `${base}${n}.md` };
			this.answers.clear();
			this.results = null;
			await this.plugin.save();
			await this.writeQuestions();
		});
	}

	private renderQuestion(page: HTMLElement, q: Question, index: number): HTMLElement {
		const card = page.createDiv({ cls: 'nomanotes-card nomanotes-question' });
		const meta = card.createDiv({ cls: 'nomanotes-row' });
		meta.createSpan({ cls: 'nomanotes-muted', text: `${index + 1}. ${q.concept}` });
		const result = this.results?.get(q.id);
		if (result) badge(meta, result.mark);
		this.markdown(card, q.prompt);
		if (q.type === 'open') {
			const input = card.createEl('textarea', { attr: { placeholder: 'Your answer', rows: '3' } });
			input.value = String(this.answers.get(q.id) ?? '');
			input.disabled = !!this.results;
			input.addEventListener('input', () => {
				this.answers.set(q.id, input.value);
				this.renderNav();
			});
		} else {
			const picked = (this.answers.get(q.id) as number[] | undefined) ?? [];
			q.options.forEach((option, i) => {
				const cls = ['nomanotes-option'];
				if (this.results && q.correct.includes(i)) cls.push('is-correct');
				if (this.results && picked.includes(i) && !q.correct.includes(i)) cls.push('is-wrong');
				const label = card.createEl('label', { cls });
				const input = label.createEl('input', { type: q.type === 'single_choice' ? 'radio' : 'checkbox', attr: { name: q.id } });
				input.checked = picked.includes(i);
				input.disabled = !!this.results;
				input.addEventListener('change', () => {
					const now = (this.answers.get(q.id) as number[] | undefined) ?? [];
					this.answers.set(q.id, q.type === 'single_choice' ? [i] : input.checked ? [...now, i] : now.filter((n) => n !== i));
					this.renderNav();
				});
				this.markdown(label, option);
			});
		}
		if (!result) return card;
		const answer = card.createDiv({ cls: 'nomanotes-nested' });
		if (result.feedback) answer.createDiv({ text: result.feedback });
		this.markdown(answer, q.sampleAnswer, 'nomanotes-muted');
		return card;
	}

	private async checkAnswers(questions: Question[]) {
		const open = questions.filter((q) => q.type === 'open');
		const blank = questions.filter((q) => {
			const a = this.answers.get(q.id);
			return Array.isArray(a) ? !a.length : !a?.trim();
		});
		if (blank.length) return void new Notice(`Nomanotes: answer question ${questions.indexOf(blank[0]!) + 1}`);
		await this.run('Checking answers…', async () => {
			const results = new Map<string, Result>();
			for (const q of questions) {
				if (q.type !== 'open') results.set(q.id, { mark: markChoice(q, this.answers.get(q.id) as number[]), feedback: '' });
			}
			if (open.length) {
				const { file, text } = await this.note();
				const items = open.map((question) => ({ question, answer: String(this.answers.get(question.id)) }));
				const raw = await completeJson(http, this.plugin.data.settings, SYSTEM, gradePrompt(text, file.basename, items));
				for (const [id, result] of readMarks(raw, open.map((q) => q.id))) results.set(id, result);
			}
			this.results = results;
			await this.writeQuestions();
		});
	}

	private async writeQuestions() {
		const set = this.plugin.data.questions[this.path];
		const file = this.file;
		if (!set?.path || !file) return;
		await this.plugin.write(set.path, questionsMarkdown({
			source: this.app.metadataCache.fileToLinktext(file, set.path),
			difficulty: this.plugin.data.settings.difficulty,
			questions: set.questions,
			answers: this.answers,
			results: this.results,
		}));
	}
}

class GlanceModal extends Modal {
	private timer = 0;
	private paused = false;

	constructor(private view: StudyView, private text: string, private seconds: number) {
		super(view.app);
	}

	onOpen() {
		this.modalEl.addClass('nomanotes-view', 'nomanotes-modal');
		this.titleEl.setText('Quick Glance');
		const row = this.contentEl.createDiv({ cls: 'nomanotes-row' });
		const clock = row.createDiv({ cls: 'nomanotes-pill' });
		const pause = iconButton(row, 'pause', 'Pause', () => {
			this.paused = !this.paused;
			setIcon(pause, this.paused ? 'play' : 'pause');
		});
		button(row, 'Return to writing', () => this.close(), true);
		void MarkdownRenderer.render(this.app, this.text, this.contentEl.createDiv({ cls: 'markdown-rendered nomanotes-markdown' }), this.view.path, this.view);
		const tick = () => {
			clock.setText(`${this.seconds}s`);
			if (this.seconds <= 0) this.close();
		};
		tick();
		this.timer = window.setInterval(() => {
			if (!this.paused) this.seconds--;
			tick();
		}, 1000);
	}

	onClose() {
		window.clearInterval(this.timer);
		this.contentEl.empty();
	}
}

class AnalysisModal extends Modal {
	constructor(private view: StudyView, private md: string, private path: string) {
		super(view.app);
	}

	onOpen() {
		this.modalEl.addClass('nomanotes-view', 'nomanotes-modal');
		this.titleEl.setText('Analysis');
		const row = this.contentEl.createDiv({ cls: 'nomanotes-row' });
		button(row, 'Copy summary', async () => {
			await navigator.clipboard.writeText(this.md.replace(/^---[\s\S]*?---\n/, ''));
			new Notice('Nomanotes: copied');
		});
		button(row, 'Open note', () => {
			this.close();
			void this.app.workspace.openLinkText(this.path, '', 'tab');
		}, true);
		void MarkdownRenderer.render(this.app, this.md.replace(/^---[\s\S]*?---\n/, ''), this.contentEl.createDiv({ cls: 'markdown-rendered nomanotes-markdown' }), this.path, this.view);
	}

	onClose() {
		this.contentEl.empty();
	}
}
