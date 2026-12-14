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

export function readGrades(raw: any, units: IdeaUnit[]): Grade[] {
	const byId = new Map(list(raw?.grades).map((g: any) => [String(g?.unitId), g]));
	return units
		.map((unit) => {
			const g = byId.get(unit.id) as any;
			const verdict = VERDICTS.find((v) => v === g?.verdict) ?? 'missing';
			return { unit, verdict, quote: verdict === 'missing' ? '' : text(g?.recallQuote, 400), reason: text(g?.reason, 400) };
		})
		.sort((a, b) => VERDICTS.indexOf(a.verdict) - VERDICTS.indexOf(b.verdict));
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

export function coverage(grades: Grade[]): number {
	if (!grades.length) return 0;
	const points = grades.reduce((sum, g) => sum + (g.verdict === 'covered' ? 1 : g.verdict === 'partial' ? 0.5 : 0), 0);
	return Math.round((points / grades.length) * 100);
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
