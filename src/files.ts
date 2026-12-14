import type { Message } from './ai';
import { locate, type Assessment, type Question, type Result } from './study';

export function safeName(name: string): string {
	return name.replace(/[\\/:*?"<>|#^[\]]/g, '').trim() || 'Untitled';
}

export function slug(text: string): string {
	return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '') || 'chat';
}

export function today(date = new Date()): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function yaml(fields: Record<string, string | number>): string {
	return `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${typeof v === 'number' ? v : JSON.stringify(v)}`).join('\n')}\n---\n`;
}

export interface Thread {
	id: string;
	title: string;
	created: string;
	note: string;
	model: string;
	messages: Message[];
}

export function chatMarkdown(t: Thread, updated: string): string {
	const fields: Record<string, string> = { id: t.id, title: t.title, created: t.created, updated };
	if (t.note) fields.note = `[[${t.note}]]`;
	fields.model = t.model;
	return yaml(fields) + t.messages.map((m) => `\n## ${m.role === 'user' ? 'User' : 'Assistant'}\n\n${m.content.trim()}\n`).join('');
}

export function parseChat(text: string): Message[] {
	const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
	return body.split(/^## (User|Assistant)[ \t]*$/m).slice(1).flatMap((part, i, all) =>
		i % 2 ? [] : [{ role: part === 'User' ? 'user' as const : 'assistant' as const, content: (all[i + 1] ?? '').trim() }]);
}

export function highlighted(recall: string, segments: Assessment['segments']): string {
	let out = '';
	let at = 0;
	for (const r of locate(recall, segments)) {
		const cls = segments[r.index]!.accurate ? 'nomanotes-accurate' : 'nomanotes-needs-check';
		out += recall.slice(at, r.start) + recall.slice(r.start, r.end).split('\n').map((line) => line.trim() ? line.replace(/^(\s*(?:[-*+]|\d+\.|#{1,6}|>)?\s*)(.*?)(\s*)$/, `$1<mark class="${cls}">$2</mark>$3`) : line).join('\n');
		at = r.end;
	}
	return out + recall.slice(at);
}

function tag(kind: 'accurate' | 'needs-check' | 'missed' | 'info', text: string): string {
	return `<mark class="nomanotes-${kind}">${text}</mark>`;
}

export interface SavedAttempt {
	source: string;
	session: string;
	number: number;
	recall: string;
	result: Assessment;
	threshold: number;
	created: string;
}

export function attemptMarkdown(a: SavedAttempt): string {
	const r = a.result;
	const list = (points: Assessment['accurate']) => points.map((p) => `- **${p.concept}** ${p.detail}`).join('\n') || '- None';
	return yaml({
		note: `[[${a.source}]]`,
		session: a.session,
		attempt: a.number,
		score: r.score,
		target: a.threshold,
		recalled: r.recalled,
		total: r.total,
		created: a.created,
	}) + `
## Recall Note

${highlighted(a.recall, r.segments)}

## Results

**Weighted idea coverage: ${r.score}%** · ${r.recalled}/${r.total} ideas recalled · target ${a.threshold}%

### ${tag('accurate', `Accurate Concepts (${r.accurate.length})`)}

${list(r.accurate)}

### ${tag('needs-check', `Missing / Needs Check (${r.gaps.length})`)}

${list(r.gaps)}
` + (r.guidance ? `\n### ${tag('info', 'Guidance')}\n\n${r.guidance}\n` : '');
}

export function analysisMarkdown(raw: any, source: string, scores: number[], threshold: number): string {
	const items = (v: unknown) => (Array.isArray(v) ? v : []) as any[];
	const final = scores[scores.length - 1] ?? 0;
	const gain = final - (scores[0] ?? 0);
	const stuck = items(raw?.stuckPointsAnalysis).map((s) =>
		`### ${s?.concept ?? ''}\n\n` + (Number(s?.attemptCountStuck) ? `Omitted in ${Math.min(Number(s.attemptCountStuck), scores.length)} of ${scores.length} attempts\n\n` : '') +
		`${tag('needs-check', 'Why it was tricky')} ${s?.whyDifficult ?? ''}\n\n${tag('accurate', 'Memory anchor')} ${s?.remedyTip ?? ''}\n`).join('\n');
	const plan = items(raw?.spacedRepetitionPlan).map((p) => `- **${p?.timing ?? ''}** ${p?.action ?? ''}`).join('\n');
	return yaml({ note: `[[${source}]]`, attempts: scores.length, score: final, target: threshold, retention: Number(raw?.retentionScore) || 0 }) + `
| Final recall | Learning gain | Total attempts | Consolidation |
| --- | --- | --- | --- |
| ${final}% (target ${threshold}%) | ${gain >= 0 ? '+' : ''}${gain}% from ${scores[0] ?? 0}% | ${scores.length} | ${Number(raw?.retentionScore) || 0}% |

## ${tag('info', 'Lesson summary')}

${String(raw?.coreLessonSummary ?? '').trim()}
` + (stuck ? `\n## ${tag('needs-check', 'Parts you got stuck on most')}\n\n${stuck}` : '') + `
## ${tag('info', 'Progression')}

${String(raw?.progressTrajectoryAnalysis ?? '').trim()}
` + (plan ? `\n## ${tag('accurate', 'Spaced review plan')}\n\n${plan}\n` : '');
}

export interface QuestionSet {
	source: string;
	difficulty: string;
	questions: Question[];
	answers: Map<string, number[] | string>;
	results: Map<string, Result> | null;
}

export function questionsMarkdown(s: QuestionSet): string {
	const got = s.results && [...s.results.values()].filter((r) => r.mark === 'got_it').length;
	return yaml({ note: `[[${s.source}]]`, difficulty: s.difficulty, questions: s.questions.length, ...(got === null ? {} : { correct: got }) }) +
		s.questions.map((q, i) => {
			const answer = s.answers.get(q.id);
			const result = s.results?.get(q.id);
			const body = q.type === 'open'
				? (answer ? `**Your answer:** ${answer}\n` : '')
				: q.options.map((o, j) => `- [${Array.isArray(answer) && answer.includes(j) ? 'x' : ' '}] ${o}${!result ? '' : q.correct.includes(j) ? ` ${tag('accurate', 'Correct')}` : Array.isArray(answer) && answer.includes(j) ? ` ${tag('missed', 'Incorrect')}` : ''}`).join('\n') + '\n';
			const verdict = result ? `\n${{ got_it: tag('accurate', 'Correct'), partial: tag('needs-check', 'Partial'), missed: tag('missed', 'Missed') }[result.mark]}${result.feedback ? ` ${result.feedback}` : ''}\n\n${tag('info', 'Sample answer')} ${q.sampleAnswer}\n` : '';
			return `\n## ${i + 1}. ${q.concept}\n\n${q.prompt}\n\n${body}${verdict}`;
		}).join('');
}
