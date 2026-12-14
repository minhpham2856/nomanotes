import { ItemView, MarkdownRenderer, Notice, type WorkspaceLeaf } from 'obsidian';
import { complete, type Message } from './ai';
import { chatSystem } from './prompts';
import { http } from './settings';
import { MAX_NOTE_CHARS, stripFrontmatter } from './study';
import { button, iconButton } from './ui';
import type NomanotesPlugin from './main';

export const CHAT_VIEW = 'nomanotes-chat';

export class ChatView extends ItemView {
	private messages: Message[] = [];
	private useNote = true;
	private busy = false;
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

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass('nomanotes-view', 'nomanotes-chat');
		const head = root.createDiv({ cls: 'nomanotes-head' });
		head.createEl('h4', { text: 'Chat' });
		iconButton(head, 'square-pen', 'New chat', () => {
			this.messages = [];
			this.render();
		});
		this.listEl = root.createDiv({ cls: 'nomanotes-messages' });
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
		this.render();
	}

	private async render() {
		this.listEl.empty();
		for (const message of this.messages) {
			const el = this.listEl.createDiv({ cls: `nomanotes-message is-${message.role}` });
			if (message.role === 'user') el.setText(message.content);
			else await MarkdownRenderer.render(this.app, message.content, el, this.app.workspace.getActiveFile()?.path ?? '', this);
		}
		if (this.busy) this.listEl.createDiv({ cls: 'nomanotes-message is-assistant is-pending', text: 'Thinking…' });
		this.listEl.scrollTop = this.listEl.scrollHeight;
	}

	private async send() {
		const content = this.input.value.trim();
		if (!content || this.busy) return;
		this.input.value = '';
		this.messages.push({ role: 'user', content });
		this.busy = true;
		await this.render();
		try {
			const file = this.useNote ? this.app.workspace.getActiveFile() : null;
			const note = file?.extension === 'md' ? stripFrontmatter(await this.app.vault.cachedRead(file)).slice(0, MAX_NOTE_CHARS) : null;
			const reply = await complete(http, this.plugin.data.settings, chatSystem(file?.basename ?? '', note), this.messages);
			this.messages.push({ role: 'assistant', content: reply });
		} catch (error) {
			this.messages.pop();
			this.input.value = content;
			new Notice('Nomanotes: ' + (error as Error).message);
		} finally {
			this.busy = false;
			await this.render();
		}
	}
}
