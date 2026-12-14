import { App, Notice, PluginSettingTab, Setting, requestUrl } from 'obsidian';
import { complete, DEFAULTS, type Http, type Provider, type ProviderKind } from './ai';
import type { Difficulty } from './prompts';
import type NomanotesPlugin from './main';

export interface Settings extends Provider {
	questionCount: number;
	difficulty: Difficulty;
}

export const DEFAULT_SETTINGS: Settings = {
	provider: 'openai',
	...DEFAULTS.openai,
	apiKey: '',
	temperature: 0.3,
	questionCount: 5,
	difficulty: 'foundational',
};

export const http: Http = async (request) => {
	const res = await requestUrl({ ...request, throw: false });
	return { status: res.status, text: res.text };
};

export class NomanotesSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: NomanotesPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.data.settings;
		const save = () => this.plugin.save();
		containerEl.empty();

		new Setting(containerEl).setName('Provider').addDropdown((d) => d
			.addOptions({ openai: 'OpenAI-compatible', anthropic: 'Anthropic', gemini: 'Google Gemini' })
			.setValue(s.provider)
			.onChange(async (value) => {
				s.provider = value as ProviderKind;
				Object.assign(s, DEFAULTS[s.provider]);
				await save();
				this.display();
			}));

		new Setting(containerEl).setName('Base URL').setDesc('OpenRouter, Ollama, LM Studio and other OpenAI-compatible APIs work here.')
			.addText((t) => t.setValue(s.baseUrl).onChange(async (value) => { s.baseUrl = value.trim(); await save(); }));

		new Setting(containerEl).setName('API key').addText((t) => {
			t.inputEl.type = 'password';
			t.setValue(s.apiKey).onChange(async (value) => { s.apiKey = value.trim(); await save(); });
		});

		new Setting(containerEl).setName('Model')
			.addText((t) => t.setValue(s.model).onChange(async (value) => { s.model = value.trim(); await save(); }));

		new Setting(containerEl).setName('Temperature').addSlider((sl) => sl
			.setLimits(0, 1, 0.1).setValue(s.temperature).setDynamicTooltip()
			.onChange(async (value) => { s.temperature = value; await save(); }));

		new Setting(containerEl).setName('Test connection').addButton((b) => b.setButtonText('Test').onClick(async () => {
			b.setDisabled(true);
			try {
				await complete(http, s, 'Reply with OK.', [{ role: 'user', content: 'Ping' }]);
				new Notice('Nomanotes: connected');
			} catch (error) {
				new Notice('Nomanotes: ' + (error as Error).message);
			} finally {
				b.setDisabled(false);
			}
		}));
	}
}
