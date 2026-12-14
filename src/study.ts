export const IMPORTANCE = ['core', 'supporting', 'detail'] as const;
export const VERDICTS = ['misconception', 'missing', 'partial', 'covered'] as const;
export const MARKS = ['missed', 'partial', 'got_it'] as const;
export const TYPES = ['single_choice', 'multiple_choice', 'open'] as const;
export const MAX_NOTE_CHARS = 40_000;
export const DUE = 'nomanotes-due';

export type Verdict = typeof VERDICTS[number];
export type Mark = typeof MARKS[number];

export interface IdeaUnit {
	id: string;
	statement: string;
	importance: typeof IMPORTANCE[number];
	precision: string;
	noteQuote: string;
}

export interface Grade {
	unit: IdeaUnit;
	verdict: Verdict;
	quote: string;
	reason: string;
}

export interface Question {
	id: string;
	type: typeof TYPES[number];
	prompt: string;
	options: string[];
	correct: number[];
	sampleAnswer: string;
	concept: string;
}

export interface Attempt {
	number: number;
	scope: 'full' | 'missed';
	recall: string;
	grades: Grade[];
	result: Assessment;
	path: string;
}

export interface Result {
	mark: Mark;
	feedback: string;
}

const text = (value: unknown, max = 2000) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function stripFrontmatter(markdown: string): string {
	return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
}

export function hash(value: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
	return (h >>> 0).toString(16);
}

export function readUnits(raw: any): IdeaUnit[] {
	const units: IdeaUnit[] = [];
	for (const entry of list(raw?.units)) {
		const e = entry as any;
		const statement = text(e?.statement, 300);
		if (!statement) continue;
		units.push({
			id: 'u' + (units.length + 1),
			statement,
			importance: IMPORTANCE.find((i) => i === e.importance) ?? 'supporting',
			precision: text(e.precision, 200),
			noteQuote: text(e.noteQuote, 400),
		});
	}
	return units;
}

export function findQuote(source: string, value: unknown): string {
	const quote = text(value, 400);
	if (!quote || source.includes(quote)) return quote;
	const pattern = quote.split(/\s+/).map((word) => word.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('\\s+');
	return source.match(new RegExp(pattern, 'u'))?.[0] ?? '';
}

export function readGrades(raw: any, units: IdeaUnit[], recall: string): Grade[] {
	const byId = new Map(list(raw?.grades).map((g: any) => [String(g?.unitId), g]));
	return units
		.map((unit) => {
			const g = byId.get(unit.id) as any;
			const verdict = VERDICTS.find((v) => v === g?.verdict) ?? 'missing';
			return { unit, verdict, quote: verdict === 'missing' ? '' : findQuote(recall, g?.recallQuote), reason: text(g?.reason, 400) };
		})
		.sort((a, b) => IMPORTANCE.indexOf(a.unit.importance) - IMPORTANCE.indexOf(b.unit.importance) || VERDICTS.indexOf(a.verdict) - VERDICTS.indexOf(b.verdict));
}

export function readQuestions(raw: any): Question[] {
	const questions: Question[] = [];
	for (const entry of list(raw?.questions)) {
		const e = entry as any;
		const type = TYPES.find((t) => t === e?.type);
		const prompt = text(e?.prompt);
		if (!type || !prompt) continue;
		const options = type === 'open' ? [] : list(e.options).map((o) => text(o, 500)).filter(Boolean);
		const correct = type === 'open' ? [] : [...new Set(list(e.correct).filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < options.length))];
		if (type !== 'open' && (options.length < 2 || !correct.length || (type === 'single_choice' && correct.length !== 1))) continue;
		questions.push({ id: 'q' + (questions.length + 1), type, prompt, options, correct, sampleAnswer: text(e.sampleAnswer), concept: text(e.concept, 80) });
	}
	return questions;
}

export function readMarks(raw: any, ids: string[]): Map<string, Result> {
	const byId = new Map(list(raw?.grades).map((g: any) => [String(g?.questionId), g]));
	return new Map(ids.map((id) => {
		const g = byId.get(id) as any;
		return [id, { mark: MARKS.find((m) => m === g?.grade) ?? 'missed', feedback: text(g?.feedback, 600) }];
	}));
}

export function markChoice(question: Question, picked: number[]): Mark {
	const correct = new Set(question.correct);
	const hits = picked.filter((i) => correct.has(i)).length;
	if (hits === correct.size && picked.length === correct.size) return 'got_it';
	return question.type === 'multiple_choice' && hits > 0 && hits === picked.length ? 'partial' : 'missed';
}

const WEIGHT = { core: 3, supporting: 2, detail: 1 };

export function coverage(grades: Grade[]): number {
	const possible = grades.reduce((sum, g) => sum + WEIGHT[g.unit.importance], 0);
	const earned = grades.reduce((sum, g) => sum + WEIGHT[g.unit.importance] * (g.verdict === 'covered' ? 1 : g.verdict === 'partial' ? 0.5 : 0), 0);
	return possible ? Math.floor((100 * earned) / possible) : 0;
}

export interface Segment {
	text: string;
	accurate: boolean;
	explanation: string;
}

export interface Point {
	concept: string;
	detail: string;
}

export interface Assessment {
	score: number;
	recalled: number;
	total: number;
	segments: Segment[];
	accurate: Point[];
	gaps: Point[];
	guidance: string;
	glance: number;
}

const point = (g: Grade): Point => ({
	concept: g.unit.statement,
	detail: [
		g.verdict === 'covered' ? '' : `${g.verdict[0]!.toUpperCase()}${g.verdict.slice(1)}.`,
		g.reason,
		g.unit.noteQuote && `Note: “${g.unit.noteQuote}”`,
		g.quote && `Recall: “${g.quote}”`,
	].filter(Boolean).join(' '),
});

export function assess(grades: Grade[], recall: string): Assessment {
	const covered = grades.filter((g) => g.verdict === 'covered');
	const gaps = grades.filter((g) => g.verdict !== 'covered');
	const quotes = new Map<string, Grade>();
	for (const g of grades) {
		const prev = g.quote && quotes.get(g.quote);
		if (g.quote && (!prev || VERDICTS.indexOf(g.verdict) < VERDICTS.indexOf(prev.verdict))) quotes.set(g.quote, g);
	}
	return {
		score: coverage(grades),
		recalled: covered.length,
		total: grades.length,
		segments: [...quotes.values()]
			.sort((a, b) => recall.indexOf(a.quote) - recall.indexOf(b.quote))
			.map((g) => ({ text: g.quote, accurate: g.verdict === 'covered', explanation: g.reason })),
		accurate: covered.map(point),
		gaps: gaps.map(point),
		guidance: gaps.length ? [...new Set(gaps.map((g) => g.reason))].slice(0, 2).join(' ') : covered[0]?.reason ?? '',
		glance: Math.min(75, 15 + gaps.length * 5),
	};
}

export function locate(draft: string, segments: Segment[]): { index: number; start: number; end: number }[] {
	const ranges: { index: number; start: number; end: number }[] = [];
	let from = 0;
	segments.forEach((segment, index) => {
		let start = draft.indexOf(segment.text, from);
		if (start < 0) start = draft.indexOf(segment.text);
		if (start < 0 || ranges.some((r) => start < r.end && start + segment.text.length > r.start)) return;
		ranges.push({ index, start, end: start + segment.text.length });
		from = start + segment.text.length;
	});
	return ranges.sort((a, b) => a.start - b.start);
}

export interface Section {
	title: string;
	level: number;
	content: string;
}

export function sections(markdown: string): Section[] {
	const out: Section[] = [];
	let fence = '';
	for (const line of markdown.split(/\r?\n/)) {
		const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
		if (marker && (!fence || marker[0] === fence[0])) fence = fence ? '' : marker;
		const heading = !fence && !marker && line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t#]*$/);
		if (heading) out.push({ title: heading[2]!, level: heading[1]!.length, content: line });
		else if (out.length) out[out.length - 1]!.content += '\n' + line;
	}
	return out.filter((s) => s.content.trim() !== s.content.split('\n')[0]!.trim());
}

export function nextInterval(previous: number, percent: number): number {
	if (percent >= 85) return previous > 0 ? Math.round(previous * 2.5) : 3;
	if (percent >= 60) return Math.max(1, previous);
	return 1;
}

export function addDays(date: Date, days: number): string {
	const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
