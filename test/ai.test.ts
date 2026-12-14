import { describe, expect, it } from 'vitest';
import { buildRequest, complete, parseJson, type Http, type Provider } from '../src/ai';

const openai: Provider = { provider: 'openai', baseUrl: 'http://localhost:1234/v1/', apiKey: 'k', model: 'm', temperature: 0.2 };

describe('buildRequest', () => {
	it('targets chat completions for OpenAI-compatible providers', () => {
		const r = buildRequest(openai, 'sys', [{ role: 'user', content: 'hi' }], true);
		expect(r.url).toBe('http://localhost:1234/v1/chat/completions');
		expect(r.headers.authorization).toBe('Bearer k');
		const body = JSON.parse(r.body);
		expect(body.messages[0]).toEqual({ role: 'system', content: 'sys' });
		expect(body.response_format).toEqual({ type: 'json_object' });
	});

	it('uses the messages API for Anthropic', () => {
		const r = buildRequest({ ...openai, provider: 'anthropic', baseUrl: 'https://api.anthropic.com' }, 'sys', [{ role: 'user', content: 'hi' }], false);
		expect(r.url).toBe('https://api.anthropic.com/v1/messages');
		expect(r.headers['x-api-key']).toBe('k');
		expect(JSON.parse(r.body).system).toBe('sys');
	});

	it('maps assistant turns to model for Gemini', () => {
		const r = buildRequest({ ...openai, provider: 'gemini', baseUrl: 'https://g.test', model: 'gemini-2.5-flash' }, 's', [
			{ role: 'user', content: 'a' },
			{ role: 'assistant', content: 'b' },
		], true);
		expect(r.url).toBe('https://g.test/v1beta/models/gemini-2.5-flash:generateContent');
		const body = JSON.parse(r.body);
		expect(body.contents.map((c: any) => c.role)).toEqual(['user', 'model']);
		expect(body.generationConfig.responseMimeType).toBe('application/json');
	});
});

describe('complete', () => {
	it('retries OpenAI-compatible JSON mode without response_format on 400', async () => {
		const bodies: any[] = [];
		const http: Http = async (r) => {
			bodies.push(JSON.parse(r.body));
			return bodies.length === 1
				? { status: 400, text: '{"error":{"message":"no json mode"}}' }
				: { status: 200, text: JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }) };
		};
		expect(await complete(http, openai, 's', [{ role: 'user', content: 'x' }], true)).toBe('{"ok":true}');
		expect(bodies[1].response_format).toBeUndefined();
	});

	it('surfaces provider errors', async () => {
		const http: Http = async () => ({ status: 401, text: '{"error":{"message":"bad key"}}' });
		await expect(complete(http, openai, 's', [])).rejects.toThrow('Provider error 401: bad key');
	});
});

describe('parseJson', () => {
	it('reads JSON wrapped in fences or prose', () => {
		expect(parseJson('Sure:\n```json\n{"a":[1]}\n```')).toEqual({ a: [1] });
		expect(() => parseJson('nope')).toThrow();
	});
});
