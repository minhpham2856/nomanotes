export type ProviderKind = 'openai' | 'anthropic' | 'gemini';

export interface Provider {
	provider: ProviderKind;
	baseUrl: string;
	apiKey: string;
	model: string;
	temperature: number;
}

export interface Message {
	role: 'user' | 'assistant';
	content: string;
}

export interface HttpRequest {
	url: string;
	method: 'POST';
	headers: Record<string, string>;
	body: string;
}

export type Http = (request: HttpRequest) => Promise<{ status: number; text: string }>;

export const PRESETS: Record<string, { label: string; provider: ProviderKind; baseUrl: string; model: string }> = {
	openrouter: { label: 'OpenRouter', provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
	openai: { label: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
	anthropic: { label: 'Anthropic', provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
	gemini: { label: 'Google Gemini', provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash' },
	groq: { label: 'Groq', provider: 'openai', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
	mistral: { label: 'Mistral', provider: 'openai', baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-small-latest' },
	deepseek: { label: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
	xai: { label: 'xAI', provider: 'openai', baseUrl: 'https://api.x.ai/v1', model: 'grok-3-mini' },
	together: { label: 'Together AI', provider: 'openai', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
	ollama: { label: 'Ollama', provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
	lmstudio: { label: 'LM Studio', provider: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'local-model' },
	custom: { label: 'Custom (OpenAI-compatible)', provider: 'openai', baseUrl: '', model: '' },
};

export function buildRequest(p: Provider, system: string, messages: Message[], json: boolean): HttpRequest {
	const base = p.baseUrl.trim().replace(/\/+$/, '');
	const headers: Record<string, string> = { 'content-type': 'application/json' };
	if (p.provider === 'anthropic') {
		return {
			url: base + '/v1/messages',
			method: 'POST',
			headers: { ...headers, 'x-api-key': p.apiKey, 'anthropic-version': '2023-06-01' },
			body: JSON.stringify({ model: p.model, max_tokens: 8192, temperature: p.temperature, system, messages }),
		};
	}
	if (p.provider === 'gemini') {
		return {
			url: `${base}/v1beta/models/${encodeURIComponent(p.model)}:generateContent`,
			method: 'POST',
			headers: { ...headers, 'x-goog-api-key': p.apiKey },
			body: JSON.stringify({
				systemInstruction: { parts: [{ text: system }] },
				contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
				generationConfig: { temperature: p.temperature, ...(json ? { responseMimeType: 'application/json' } : {}) },
			}),
		};
	}
	return {
		url: base + '/chat/completions',
		method: 'POST',
		headers: p.apiKey ? { ...headers, authorization: 'Bearer ' + p.apiKey } : headers,
		body: JSON.stringify({
			model: p.model,
			temperature: p.temperature,
			messages: [{ role: 'system', content: system }, ...messages],
			...(json ? { response_format: { type: 'json_object' } } : {}),
		}),
	};
}

function parse(text: string): any {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

export function readReply(kind: ProviderKind, body: any): string {
	if (kind === 'anthropic') return (body?.content ?? []).map((part: any) => part?.text ?? '').join('');
	if (kind === 'gemini') return (body?.candidates?.[0]?.content?.parts ?? []).map((part: any) => part?.text ?? '').join('');
	return body?.choices?.[0]?.message?.content ?? '';
}

export async function complete(http: Http, p: Provider, system: string, messages: Message[], json = false): Promise<string> {
	if (!p.model.trim()) throw new Error('Set a model in Nomanotes settings.');
	let res = await http(buildRequest(p, system, messages, json));
	if (json && p.provider === 'openai' && res.status === 400) res = await http(buildRequest(p, system, messages, false));
	const body = parse(res.text);
	if (res.status >= 400) {
		const detail = body?.error?.message ?? body?.message ?? res.text.slice(0, 200);
		throw new Error(`Provider error ${res.status}: ${detail}`);
	}
	const reply = readReply(p.provider, body).trim();
	if (!reply) throw new Error('The provider returned an empty reply.');
	return reply;
}

export function parseJson(text: string): any {
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	const value = start < 0 || end < start ? null : parse(text.slice(start, end + 1));
	if (!value || typeof value !== 'object') throw new Error('The provider did not return valid JSON.');
	return value;
}

export async function completeJson(http: Http, p: Provider, system: string, prompt: string): Promise<any> {
	return parseJson(await complete(http, p, system, [{ role: 'user', content: prompt }], true));
}
