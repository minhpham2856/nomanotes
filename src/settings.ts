import { App, Notice, PluginSettingTab, Setting, normalizePath, requestUrl } from 'obsidian';
import { complete, PRESETS, type Http, type Provider } from './ai';
import type { Difficulty } from './prompts';
import type NomanotesPlugin from './main';

export interface Settings extends Provider {
	preset: string;
	questionCount: number;
	difficulty: Difficulty;
	threshold: number;
	recallFolder: string;
	chatFolder: string;
}

export const DEFAULT_SETTINGS: Settings = {
	preset: 'openrouter',
	provider: 'openai',
	baseUrl: PRESETS.openrouter!.baseUrl,
	model: PRESETS.openrouter!.model,
	apiKey: '',
	temperature: 0.3,
	questionCount: 5,
	difficulty: 'foundational',
	threshold: 80,
	recallFolder: 'Recalls',
	chatFolder: 'Chats',
};

export const http: Http = async (request) => {
	const res = await requestUrl({ ...request, throw: false });
	return { status: res.status, text: res.text };
};

const folder = (value: string, fallback: string) => normalizePath(value.trim() || fallback);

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
			.addOptions(Object.fromEntries(Object.entries(PRESETS).map(([id, p]) => [id, p.label])))
			.setValue(s.preset)
			.onChange(async (value) => {
				const { provider, baseUrl, model } = PRESETS[value]!;
				Object.assign(s, { preset: value, provider, baseUrl: baseUrl || s.baseUrl, model: model || s.model });
				await save();
				this.display();
			}));

		new Setting(containerEl).setName('Base URL').setDesc('Any OpenAI-compatible endpoint works with Custom.')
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

		new Setting(containerEl).setName('Recall folder')
			.addText((t) => t.setPlaceholder('Recalls').setValue(s.recallFolder).onChange(async (value) => { s.recallFolder = folder(value, 'Recalls'); await save(); }));

		new Setting(containerEl).setName('Chat folder')
			.addText((t) => t.setPlaceholder('Chats').setValue(s.chatFolder).onChange(async (value) => { s.chatFolder = folder(value, 'Chats'); await save(); }));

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
