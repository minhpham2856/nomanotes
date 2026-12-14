import { ItemView, MarkdownRenderer, Notice, TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { completeJson } from './ai';
import { assessPrompt, DIFFICULTIES, gradePrompt, ideasPrompt, questionsPrompt, SYSTEM, type Difficulty } from './prompts';
import { http } from './settings';
import {
	addDays, coverage, DUE, hash, markChoice, MAX_NOTE_CHARS, nextInterval, readGrades, readMarks, readQuestions, readUnits,
	stripFrontmatter, VERDICTS, type Grade, type Question, type Result,
} from './study';
import { badge, button } from './ui';
import type NomanotesPlugin from './main';

export const STUDY_VIEW = 'nomanotes-study';
export type Mode = 'recall' | 'questions';

interface Report {
	grades: Grade[];
	percent: number;
	due: string;
}

export class StudyView extends ItemView {
	private path = '';
	private mode: Mode = 'recall';
	private busy = '';
	private recall = '';
	private report: Report | null = null;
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
		if (state.path !== this.path) {
			this.recall = '';
			this.report = null;
			this.answers.clear();
			this.results = null;
		}
		this.path = state.path ?? this.path;
		this.mode = state.mode ?? this.mode;
		await super.setState(state, result);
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
		void MarkdownRenderer.render(this.app, text, parent.createDiv({ cls: ['nomanotes-markdown', cls ?? ''] }), this.path, this);
	}

	private render() {
		const root = this.contentEl;
		root.empty();
		const file = this.file;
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
		if (this.report) return this.renderReport(page, this.report);
		const card = page.createDiv({ cls: 'nomanotes-card' });
		const input = card.createEl('textarea', { cls: 'nomanotes-recall', attr: { placeholder: 'Write everything you remember' } });
		input.value = this.recall;
		input.addEventListener('input', () => (this.recall = input.value));
		const row = card.createDiv({ cls: 'nomanotes-row' });
		const due = this.app.metadataCache.getFileCache(this.file!)?.frontmatter?.[DUE];
		row.createSpan({ cls: 'nomanotes-muted', text: due ? `Due ${due}` : '' });
		button(row, 'Check recall', () => this.checkRecall(), true);
		window.setTimeout(() => input.focus(), 0);
	}

	private async checkRecall() {
		if (!this.recall.trim()) return void new Notice('Nomanotes: write your recall first');
		await this.run('Checking your recall…', async () => {
			const { file, text } = await this.note();
			const { settings, ideas } = this.plugin.data;
			const key = hash(text);
			let units = ideas[file.path]?.hash === key ? ideas[file.path]!.units : [];
			if (!units.length) {
				units = readUnits(await completeJson(http, settings, SYSTEM, ideasPrompt(text, file.basename)));
				if (!units.length) throw new Error('No ideas found in this note.');
				ideas[file.path] = { hash: key, units };
				await this.plugin.save();
			}
			const grades = readGrades(await completeJson(http, settings, SYSTEM, assessPrompt(units, this.recall)), units);
			const percent = coverage(grades);
			let due = '';
			await this.app.fileManager.processFrontMatter(file, (fm) => {
				const interval = nextInterval(Number(fm['nomanotes-interval']) || 0, percent);
				due = addDays(new Date(), interval);
				fm[DUE] = due;
				fm['nomanotes-interval'] = interval;
				fm['nomanotes-recalls'] = (Number(fm['nomanotes-recalls']) || 0) + 1;
				fm['nomanotes-coverage'] = percent;
			});
			this.report = { grades, percent, due };
		});
	}

	private renderReport(page: HTMLElement, report: Report) {
		const summary = page.createDiv({ cls: 'nomanotes-card nomanotes-summary' });
		summary.createDiv({ cls: 'nomanotes-score', text: `${report.percent}%` });
		const counts = summary.createDiv({ cls: 'nomanotes-counts' });
		for (const verdict of [...VERDICTS].reverse()) {
			const n = report.grades.filter((g) => g.verdict === verdict).length;
			if (n) badge(counts, verdict, `${n} ${verdict}`);
		}
		summary.createDiv({ cls: 'nomanotes-muted', text: `Next recall ${report.due}` });
		const list = page.createDiv({ cls: 'nomanotes-card nomanotes-list' });
		for (const grade of report.grades) {
			const item = list.createDiv({ cls: 'nomanotes-item' });
			badge(item, grade.verdict);
			item.createDiv({ cls: 'nomanotes-statement', text: grade.unit.statement });
			if (grade.quote) item.createEl('blockquote', { text: grade.quote });
			if (grade.reason) item.createDiv({ cls: 'nomanotes-muted', text: grade.reason });
		}
		const row = page.createDiv({ cls: 'nomanotes-row' });
		button(row, 'Open note', () => this.app.workspace.getLeaf(false).openFile(this.file!));
		button(row, 'Recall again', () => {
			this.report = null;
			this.recall = '';
			this.render();
		}, true);
	}

	private renderQuestions(page: HTMLElement) {
		const set = this.plugin.data.questions[this.path];
		if (!set?.questions.length) return this.renderSetup(page);
		set.questions.forEach((q, index) => this.renderQuestion(page, q, index));
		const row = page.createDiv({ cls: 'nomanotes-row' });
		button(row, 'New set', () => {
			delete this.plugin.data.questions[this.path];
			this.answers.clear();
			this.results = null;
			this.render();
		});
		if (this.results) {
			const got = [...this.results.values()].filter((r) => r.mark === 'got_it').length;
			row.createSpan({ cls: 'nomanotes-muted', text: `${got}/${set.questions.length} correct` });
			button(row, 'Try again', () => {
				this.answers.clear();
				this.results = null;
				this.render();
			}, true);
		} else button(row, 'Check answers', () => this.checkAnswers(set.questions), true);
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
			questions[file.path] = { hash: hash(text), questions: list };
			this.answers.clear();
			this.results = null;
			await this.plugin.save();
		});
	}

	private renderQuestion(page: HTMLElement, q: Question, index: number) {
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
			input.addEventListener('input', () => this.answers.set(q.id, input.value));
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
				});
				this.markdown(label, option);
			});
		}
		if (!result) return;
		const answer = card.createDiv({ cls: 'nomanotes-nested' });
		if (result.feedback) answer.createDiv({ text: result.feedback });
		this.markdown(answer, q.sampleAnswer, 'nomanotes-muted');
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
		});
	}
}
