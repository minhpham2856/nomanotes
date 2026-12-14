import { Menu, setIcon, type App, type WorkspaceLeaf } from 'obsidian';

const TOOLS = [
	['undo', 'undo-2', 'Undo'], ['redo', 'redo-2', 'Redo'], '|',
	['heading', 'heading', 'Heading'], '|',
	['toggle-bold', 'bold', 'Bold'], ['toggle-italics', 'italic', 'Italic'], ['toggle-strikethrough', 'strikethrough', 'Strikethrough'],
	['toggle-highlight', 'highlighter', 'Highlight'], ['toggle-code', 'code', 'Inline code'], ['toggle-inline-math', 'sigma', 'Math'],
	['clear-formatting', 'remove-formatting', 'Clear formatting'], '|',
	['insert-link', 'link', 'Link'], ['toggle-bullet-list', 'list', 'Bulleted list'], ['toggle-numbered-list', 'list-ordered', 'Numbered list'],
	['toggle-checklist-status', 'list-checks', 'Checklist'], ['unindent-list', 'indent-decrease', 'Decrease indent'], ['indent-list', 'indent-increase', 'Increase indent'], '|',
	['toggle-blockquote', 'quote', 'Quote'], ['insert-callout', 'message-square-quote', 'Callout'], ['insert-codeblock', 'square-code', 'Code block'],
	['insert-table', 'table', 'Table'], ['insert-horizontal-rule', 'minus', 'Divider'],
] as const;

const HEADINGS = ['Normal text', 'Heading 1', 'Heading 2', 'Heading 3', 'Heading 4', 'Heading 5', 'Heading 6'];

function run(app: App, leaf: WorkspaceLeaf, id: string) {
	app.workspace.setActiveLeaf(leaf, { focus: true });
	(app as any).commands.executeCommandById(`editor:${id}`);
}

export function mountToolbars(app: App) {
	for (const leaf of app.workspace.getLeavesOfType('markdown')) {
		const content = leaf.view.containerEl.querySelector<HTMLElement>(':scope > .view-content');
		if (!content || content.querySelector(':scope > .nomanotes-toolbar')) continue;
		const bar = createDiv({ cls: 'nomanotes-toolbar' });
		content.prepend(bar);
		for (const tool of TOOLS) {
			if (tool === '|') {
				bar.createDiv({ cls: 'nomanotes-toolbar-sep' });
				continue;
			}
			const [id, icon, label] = tool;
			const el = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
			setIcon(el, icon);
			el.addEventListener('mousedown', (e) => e.preventDefault());
			el.addEventListener('click', () => {
				if (id !== 'heading') return run(app, leaf, id);
				const menu = new Menu();
				HEADINGS.forEach((title, i) => menu.addItem((item) => item.setTitle(title).onClick(() => run(app, leaf, `set-heading-${i}`))));
				(menu as any).dom.addClass('nomanotes-toolbar-menu');
				menu.showAtPosition({ x: el.getBoundingClientRect().left, y: bar.getBoundingClientRect().bottom + 4 });
			});
		}
	}
}

export function countWords(text: string): number {
	return text.match(/[\p{L}\p{N}'’-]+/gu)?.length ?? 0;
}
