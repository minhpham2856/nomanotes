import { describe, expect, it } from 'vitest';
import { analysisMarkdown, attemptMarkdown, chatMarkdown, highlighted, parseChat, questionsMarkdown, safeName, slug, today } from '../src/files';
import { assess, coverage, locate, readGrades, readUnits, sections } from '../src/study';

const units = readUnits({ units: [
	{ statement: 'Cells make ATP', importance: 'core', noteQuote: 'ATP' },
	{ statement: 'Mitochondria have two membranes', importance: 'detail', noteQuote: 'two' },
] });
const recall = 'Cells make ATP.\n- membranes: one';
const grades = readGrades({ grades: [
	{ unitId: 'u1', verdict: 'covered', recallQuote: 'Cells   make ATP', reason: 'Right.' },
	{ unitId: 'u2', verdict: 'misconception', recallQuote: 'membranes: one', reason: 'There are two.' },
] }, units, recall);

describe('files', () => {
	it('names and slugs', () => {
		expect(slug('What is ATP? Café notes!')).toBe('what-is-atp-cafe-notes');
		expect(slug('???')).toBe('chat');
		expect(safeName('a/b:c#d')).toBe('abcd');
		expect(today(new Date(2026, 0, 5))).toBe('2026-01-05');
	});

	it('round-trips chat threads', () => {
		const md = chatMarkdown({ id: 'x', title: 'Say "hi": now', created: 'c', note: 'Bio', model: 'm', messages: [
			{ role: 'user', content: 'Hi' },
			{ role: 'assistant', content: '```ts\nconst a = 1;\n```\n\n### Done' },
		] }, 'u');
		expect(md).toContain('title: "Say \\"hi\\": now"\n');
		expect(md).toContain('note: "[[Bio]]"');
		expect(md).toContain('\n## User\n\nHi\n');
		expect(parseChat(md)).toEqual([
			{ role: 'user', content: 'Hi' },
			{ role: 'assistant', content: '```ts\nconst a = 1;\n```\n\n### Done' },
		]);
	});

	it('assesses with weights, quotes and highlights', () => {
		expect(grades.map((g) => g.quote)).toEqual(['Cells make ATP', 'membranes: one']);
		expect(coverage(grades)).toBe(75);
		const result = assess(grades, recall);
		expect(result.segments.map((s) => s.accurate)).toEqual([true, false]);
		expect(locate(recall, result.segments).map((r) => r.start)).toEqual([0, 18]);
		expect(highlighted(recall, result.segments)).toBe('<mark class="nomanotes-accurate">Cells make ATP</mark>.\n- <mark class="nomanotes-needs-check">membranes: one</mark>');
		const md = attemptMarkdown({ source: 'Bio', session: '2026-01-05-session-1', number: 2, recall, result, threshold: 80, created: 'now' });
		expect(md).toContain('---\n\n## Recall Note\n\n');
		expect(md).toContain('note: "[[Bio]]"\nsession: "2026-01-05-session-1"\nattempt: 2');
		expect(md).toContain('### <mark class="nomanotes-accurate">Accurate Concepts (1)</mark>\n\n- **Cells make ATP** Right.');
		expect(md).toContain('### <mark class="nomanotes-needs-check">Missing / Needs Check (1)</mark>\n\n- **Mitochondria have two membranes** Misconception. There are two.');
	});

	it('splits sections outside code fences', () => {
		const list = sections('# A\ntext\n```\n# not\n```\n## B\nmore\n## Empty\n');
		expect(list.map((s) => [s.title, s.level])).toEqual([['A', 1], ['B', 2]]);
	});

	it('writes analysis notes', () => {
		const md = analysisMarkdown({ coreLessonSummary: 'Sum', retentionScore: 70, stuckPointsAnalysis: [{ concept: 'X', whyDifficult: 'W', remedyTip: 'R', attemptCountStuck: 2 }], spacedRepetitionPlan: [{ timing: '1 day', action: 'Recall' }] }, 'Bio', [40, 85], 80);
		expect(md).toContain('| 85% (target 80%) | +45% from 40% | 2 | 70% |');
		expect(md).toContain('### X\n\nOmitted in 2 of 2 attempts');
		expect(md).toContain('- **1 day** Recall');
	});

	it('writes question sets with answers and results', () => {
		const questions = [
			{ id: 'q1', type: 'single_choice' as const, prompt: 'Pick', options: ['A', 'B'], correct: [1], sampleAnswer: 'B', concept: 'C1' },
			{ id: 'q2', type: 'open' as const, prompt: 'Explain', options: [], correct: [], sampleAnswer: 'S', concept: 'C2' },
		];
		const answers = new Map<string, number[] | string>([['q1', [0]], ['q2', 'Mine']]);
		expect(questionsMarkdown({ source: 'Bio', difficulty: 'foundational', questions, answers, results: null })).not.toContain('correct:');
		const md = questionsMarkdown({ source: 'Bio', difficulty: 'foundational', questions, answers, results: new Map([['q1', { mark: 'missed', feedback: '' }], ['q2', { mark: 'partial', feedback: 'Good' }]]) });
		expect(md).toContain('note: "[[Bio]]"\ndifficulty: "foundational"\nquestions: 2\ncorrect: 0');
		expect(md).toContain('## 1. C1\n\nPick\n\n- [x] A <mark class="nomanotes-missed">Incorrect</mark>\n- [ ] B <mark class="nomanotes-accurate">Correct</mark>\n\n<mark class="nomanotes-missed">Missed</mark>');
		expect(md).toContain('**Your answer:** Mine\n\n<mark class="nomanotes-needs-check">Partial</mark> Good\n\n<mark class="nomanotes-info">Sample answer</mark> S');
	});
});
