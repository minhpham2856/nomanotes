import { FuzzySuggestModal, normalizePath, Plugin, TFile, type WorkspaceLeaf } from 'obsidian';
import { ChatView, CHAT_VIEW } from './chatView';
import { DEFAULT_SETTINGS, NomanotesSettingTab, type Settings } from './settings';
import { StudyView, STUDY_VIEW, type Mode } from './studyView';
import { addDays, DUE, type Attempt, type IdeaUnit, type Question } from './study';

export interface Data {
	settings: Settings;
	ideas: Record<string, { hash: string; units: IdeaUnit[] }>;
	questions: Record<string, { hash: string; questions: Question[]; path?: string }>;
	recalls: Record<string, { session: string; due: string; attempts: Attempt[] }>;
}

export default class NomanotesPlugin extends Plugin {
	data!: Data;

	async onload() {
		const stored = (await this.loadData()) ?? {};
		this.data = {
			settings: { ...DEFAULT_SETTINGS, ...(stored.settings && { preset: stored.settings.provider === 'openai' ? 'custom' : stored.settings.provider }), ...stored.settings },
			ideas: stored.ideas ?? {},
			questions: stored.questions ?? {},
			recalls: stored.recalls ?? {},
		};

		this.registerView(CHAT_VIEW, (leaf) => new ChatView(leaf, this));
		this.registerView(STUDY_VIEW, (leaf) => new StudyView(leaf, this));
		this.addSettingTab(new NomanotesSettingTab(this.app, this));

		this.addRibbonIcon('message-circle', 'Nomanotes chat', () => this.openChat());
		this.addRibbonIcon('brain', 'Nomanotes recall', () => this.studyActive('recall'));

		this.addCommand({ id: 'open-chat', name: 'Open chat', callback: () => this.openChat() });
		this.addCommand({ id: 'recall', name: 'Recall current note', checkCallback: (check) => this.withActive(check, 'recall') });
		this.addCommand({ id: 'questions', name: 'Practice questions for current note', checkCallback: (check) => this.withActive(check, 'questions') });
		this.addCommand({ id: 'due', name: 'Notes due for recall', callback: () => new DueModal(this).open() });

		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			if (!(file instanceof TFile) || file.extension !== 'md') return;
			menu.addItem((item) => item.setTitle('Recall with Nomanotes').setIcon('brain').onClick(() => this.study(file, 'recall')));
			menu.addItem((item) => item.setTitle('Practice questions').setIcon('list-checks').onClick(() => this.study(file, 'questions')));
		}));

		this.registerEvent(this.app.vault.on('rename', async (file, oldPath) => {
			for (const store of [this.data.ideas, this.data.questions, this.data.recalls] as Record<string, unknown>[]) {
				if (!(oldPath in store)) continue;
				store[file.path] = store[oldPath];
				delete store[oldPath];
			}
			await this.save();
		}));
	}

	async save() {
		await this.saveData(this.data);
	}

	dir(kind: 'Chats' | 'Recalls' | 'Questions'): string {
		return normalizePath(`${this.data.settings.folder}/${kind}`);
	}

	async write(path: string, md: string) {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (file instanceof TFile) return this.app.vault.modify(file, md);
		await this.folder(path.split('/').slice(0, -1).join('/'));
		await this.app.vault.create(path, md);
	}

	async folder(path: string) {
		const parts = normalizePath(path).split('/');
		for (let i = 1; i <= parts.length; i++) {
			const dir = parts.slice(0, i).join('/');
			if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
		}
	}

	private withActive(check: boolean, mode: Mode): boolean {
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== 'md') return false;
		if (!check) void this.study(file, mode);
		return true;
	}

	private studyActive(mode: Mode) {
		if (!this.withActive(false, mode)) new DueModal(this).open();
	}

	async openChat() {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(CHAT_VIEW)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			await leaf?.setViewState({ type: CHAT_VIEW, active: true });
		}
		if (leaf) await workspace.revealLeaf(leaf);
	}

	async study(file: TFile, mode: Mode) {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(STUDY_VIEW)[0] ?? workspace.getLeaf('tab');
		await leaf.setViewState({ type: STUDY_VIEW, active: true, state: { path: file.path, mode } });
		await workspace.revealLeaf(leaf);
	}

	dueFiles(): TFile[] {
		const today = addDays(new Date(), 0);
		const due = (file: TFile) => String(this.app.metadataCache.getFileCache(file)?.frontmatter?.[DUE] ?? '');
		return this.app.vault.getMarkdownFiles()
			.filter((file) => due(file) && due(file) <= today)
			.sort((a, b) => due(a).localeCompare(due(b)));
	}
}

class DueModal extends FuzzySuggestModal<TFile> {
	constructor(private plugin: NomanotesPlugin) {
		super(plugin.app);
		this.setPlaceholder('Notes due for recall');
		this.emptyStateText = 'Nothing due';
	}

	getItems(): TFile[] {
		return this.plugin.dueFiles();
	}

	getItemText(file: TFile): string {
		return file.basename;
	}

	onChooseItem(file: TFile): void {
		void this.plugin.study(file, 'recall');
	}
}
