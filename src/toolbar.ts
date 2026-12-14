import { Menu, setIcon, type App, type WorkspaceLeaf } from 'obsidian';

const TOOLS = [
	['undo', 'tabler-arrow-back-up', 'Undo'], ['redo', 'tabler-arrow-forward-up', 'Redo'], '|',
	['heading', 'tabler-heading', 'Heading'], '|',
	['toggle-bold', 'tabler-bold', 'Bold'], ['toggle-italics', 'tabler-italic', 'Italic'], ['toggle-strikethrough', 'tabler-strikethrough', 'Strikethrough'],
	['toggle-highlight', 'tabler-highlight', 'Highlight'], ['toggle-code', 'tabler-code', 'Inline code'], ['toggle-inline-math', 'tabler-sum', 'Math'],
	['clear-formatting', 'tabler-clear-formatting', 'Clear formatting'], '|',
	['insert-link', 'tabler-link', 'Link'], ['toggle-bullet-list', 'tabler-list', 'Bulleted list'], ['toggle-numbered-list', 'tabler-list-numbers', 'Numbered list'],
	['toggle-checklist-status', 'tabler-list-check', 'Checklist'], ['unindent-list', 'tabler-indent-decrease', 'Decrease indent'], ['indent-list', 'tabler-indent-increase', 'Increase indent'], '|',
	['toggle-blockquote', 'tabler-blockquote', 'Quote'], ['insert-callout', 'tabler-info-square-rounded', 'Callout'], ['insert-codeblock', 'tabler-source-code', 'Code block'],
	['insert-table', 'tabler-table', 'Table'], ['insert-horizontal-rule', 'tabler-separator-horizontal', 'Divider'],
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
