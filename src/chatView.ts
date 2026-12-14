import { ItemView, MarkdownRenderer, Notice, TFile, type WorkspaceLeaf } from 'obsidian';
import { complete } from './ai';
import { chatMarkdown, parseChat, slug, today, type Thread } from './files';
import { chatSystem } from './prompts';
import { http } from './settings';
import { MAX_NOTE_CHARS, stripFrontmatter } from './study';
import { button, iconButton } from './ui';
import type NomanotesPlugin from './main';

export const CHAT_VIEW = 'nomanotes-chat';

export class ChatView extends ItemView {
	private thread = this.blank();
	private path = '';
	private useNote = true;
	private busy = false;
	private picker!: HTMLSelectElement;
	private listEl!: HTMLElement;
	private input!: HTMLTextAreaElement;

	constructor(leaf: WorkspaceLeaf, private plugin: NomanotesPlugin) {
		super(leaf);
	}

	getViewType() {
		return CHAT_VIEW;
	}

	getDisplayText() {
		return 'Nomanotes chat';
	}

	getIcon() {
		return 'message-circle';
	}

	private blank(): Thread {
		return { id: Date.now().toString(36), title: '', created: new Date().toISOString(), note: '', model: '', messages: [] };
	}

	private threads(): TFile[] {
		const root = this.plugin.data.settings.chatFolder + '/';
		return this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(root)).sort((a, b) => b.stat.mtime - a.stat.mtime);
	}

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass('nomanotes-view', 'nomanotes-chat');
		const head = root.createDiv({ cls: 'nomanotes-head' });
		this.picker = head.createEl('select', { cls: 'dropdown nomanotes-picker', attr: { 'aria-label': 'Chat history' } });
		this.picker.addEventListener('focus', () => this.fillPicker());
		this.picker.addEventListener('change', () => this.openThread(this.picker.value));
		iconButton(head, 'square-pen', 'New chat', () => this.openThread(''));
		this.listEl = root.createDiv({ cls: 'nomanotes-messages' });
		this.listEl.addEventListener('click', (event) => {
			const link = (event.target as HTMLElement).closest('a.internal-link');
			if (!link) return;
			event.preventDefault();
			void this.app.workspace.openLinkText(link.getAttr('data-href') ?? link.getAttr('href') ?? '', this.path, event.ctrlKey || event.metaKey);
		});
		const composer = root.createDiv({ cls: 'nomanotes-card nomanotes-composer' });
		this.input = composer.createEl('textarea', { attr: { placeholder: 'Ask about your note', rows: '3' } });
		this.input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
				event.preventDefault();
				void this.send();
			}
		});
		const row = composer.createDiv({ cls: 'nomanotes-row' });
		const toggle = row.createEl('label', { cls: 'nomanotes-toggle' });
		const box = toggle.createEl('input', { type: 'checkbox' });
		box.checked = this.useNote;
		box.addEventListener('change', () => (this.useNote = box.checked));
		toggle.createSpan({ text: 'Use current note' });
		button(row, 'Send', () => this.send(), true);
		this.fillPicker();
		await this.render();
	}

	private fillPicker() {
		this.picker.empty();
		this.picker.createEl('option', { text: 'New chat', value: '' });
		for (const file of this.threads()) {
			const title = file.path === this.path ? this.thread.title : this.app.metadataCache.getFileCache(file)?.frontmatter?.title;
			this.picker.createEl('option', { text: String(title ?? file.basename), value: file.path });
		}
		this.picker.value = this.path;
	}

	private async openThread(path: string) {
		if (this.busy) return;
		const file = this.app.vault.getAbstractFileByPath(path);
		this.thread = this.blank();
		this.path = '';
		if (file instanceof TFile) {
			const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
			this.thread = {
				id: String(fm.id ?? this.thread.id),
				title: String(fm.title ?? file.basename),
				created: String(fm.created ?? this.thread.created),
				note: String(fm.note ?? '').replace(/^\[\[|\]\]$/g, ''),
				model: String(fm.model ?? ''),
				messages: parseChat(await this.app.vault.read(file)),
			};
			this.path = file.path;
		}
		this.fillPicker();
		await this.render();
	}

	private async render() {
		this.listEl.empty();
		for (const message of this.thread.messages) {
			const el = this.listEl.createDiv({ cls: `nomanotes-message is-${message.role} markdown-rendered` });
			await MarkdownRenderer.render(this.app, message.content, el, this.path || this.app.workspace.getActiveFile()?.path || '', this);
		}
		if (this.busy) this.listEl.createDiv({ cls: 'nomanotes-message is-assistant is-pending', text: 'Thinking…' });
		this.listEl.scrollTop = this.listEl.scrollHeight;
	}

	private async persist() {
		const { vault } = this.app;
		const t = this.thread;
		const md = chatMarkdown(t, new Date().toISOString());
		const file = vault.getAbstractFileByPath(this.path);
		if (file instanceof TFile) return vault.modify(file, md);
		const root = this.plugin.data.settings.chatFolder;
		await this.plugin.folder(root);
		const base = `${root}/${today()}-${slug(t.title)}`;
		let path = `${base}.md`;
		for (let n = 2; vault.getAbstractFileByPath(path); n++) path = `${base}-${n}.md`;
		this.path = path;
		await vault.create(path, md);
	}

	private async send() {
		const content = this.input.value.trim();
		if (!content || this.busy) return;
		const t = this.thread;
		this.input.value = '';
		t.messages.push({ role: 'user', content });
		this.busy = true;
		await this.render();
		try {
			const active = this.app.workspace.getActiveFile();
			const named = t.note ? this.app.metadataCache.getFirstLinkpathDest(t.note, this.path) : null;
			const file = this.useNote ? (active?.extension === 'md' && !active.path.startsWith(this.plugin.data.settings.chatFolder + '/') ? active : named) : null;
			const note = file ? stripFrontmatter(await this.app.vault.cachedRead(file)).slice(0, MAX_NOTE_CHARS) : null;
			const { settings } = this.plugin.data;
			const reply = await complete(http, settings, chatSystem(file?.basename ?? '', note), t.messages);
			t.messages.push({ role: 'assistant', content: reply });
			t.title ||= content.replace(/\s+/g, ' ').slice(0, 60);
			if (file) t.note = this.app.metadataCache.fileToLinktext(file, this.path || settings.chatFolder);
			t.model = settings.model;
			await this.persist().catch((error) => new Notice('Nomanotes: ' + (error as Error).message));
		} catch (error) {
			t.messages.pop();
			this.input.value = content;
			new Notice('Nomanotes: ' + (error as Error).message);
		} finally {
			this.busy = false;
			this.fillPicker();
			await this.render();
		}
	}
}
