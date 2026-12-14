import { describe, expect, it } from 'vitest';
import { addDays, coverage, markChoice, nextInterval, readGrades, readMarks, readQuestions, readUnits, stripFrontmatter } from '../src/study';

describe('study', () => {
	it('strips frontmatter', () => {
		expect(stripFrontmatter('---\na: 1\n---\n# Hi\n')).toBe('# Hi');
		expect(stripFrontmatter('No frontmatter')).toBe('No frontmatter');
	});

	it('reads units and fills missing grades as missing, core first', () => {
		const units = readUnits({ units: [{ statement: 'A', importance: 'core' }, { statement: '' }, { statement: 'B', importance: 'x' }] });
		expect(units.map((u) => [u.id, u.importance])).toEqual([['u1', 'core'], ['u2', 'supporting']]);
		const grades = readGrades({ grades: [{ unitId: 'u1', verdict: 'covered', recallQuote: 'a', reason: 'ok' }] }, units, 'a');
		expect(grades.map((g) => g.verdict)).toEqual(['covered', 'missing']);
		expect(coverage(grades)).toBe(60);
	});

	it('drops malformed questions', () => {
		const qs = readQuestions({ questions: [
			{ type: 'single_choice', prompt: 'P', options: ['a', 'b'], correct: [0, 1] },
			{ type: 'single_choice', prompt: 'P', options: ['a', 'b'], correct: [1] },
			{ type: 'multiple_choice', prompt: 'M', options: ['a', 'b', 'c'], correct: [0, 2, 9] },
			{ type: 'open', prompt: 'O', options: ['x'], correct: [0], sampleAnswer: 'S' },
			{ type: 'essay', prompt: 'E' },
		] });
		expect(qs.map((q) => [q.id, q.type, q.correct])).toEqual([['q1', 'single_choice', [1]], ['q2', 'multiple_choice', [0, 2]], ['q3', 'open', []]]);
		expect(markChoice(qs[1]!, [0, 2])).toBe('got_it');
		expect(markChoice(qs[1]!, [0])).toBe('partial');
		expect(markChoice(qs[1]!, [0, 1])).toBe('missed');
		expect(markChoice(qs[0]!, [0])).toBe('missed');
	});

	it('defaults unknown open grades to missed', () => {
		const marks = readMarks({ grades: [{ questionId: 'q1', grade: 'got_it', feedback: 'Good' }] }, ['q1', 'q2']);
		expect(marks.get('q1')).toEqual({ mark: 'got_it', feedback: 'Good' });
		expect(marks.get('q2')?.mark).toBe('missed');
	});

	it('spaces recalls by coverage', () => {
		expect(nextInterval(0, 90)).toBe(3);
		expect(nextInterval(3, 90)).toBe(8);
		expect(nextInterval(8, 70)).toBe(8);
		expect(nextInterval(8, 40)).toBe(1);
		expect(addDays(new Date(2026, 11, 30), 3)).toBe('2027-01-02');
	});
});
