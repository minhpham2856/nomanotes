import filled from '@tabler/icons/tabler-nodes-filled.json';
import outline from '@tabler/icons/tabler-nodes-outline.json';
import { addIcon, FuzzySuggestModal, getIconIds, setIcon, type FuzzyMatch } from 'obsidian';
import type NomanotesPlugin from './main';

type Nodes = [string, Record<string, string>][];

const paths = (nodes: Nodes) => nodes.map(([tag, attrs]) => `<${tag}${Object.entries(attrs).map(([key, value]) => ` ${key}="${value}"`).join('')}/>`).join('');

export function addTablerIcons() {
	for (const [name, nodes] of Object.entries(outline as unknown as Record<string, Nodes>)) {
		const solid = (filled as unknown as Record<string, Nodes>)[name];
		addIcon(`tabler-${name}`, (solid ? `<g class="nomanotes-filled" transform="scale(4.1667)" fill="currentColor" stroke="none">${paths(solid)}</g>` : '')
			+ `<g class="nomanotes-outline" transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths(nodes)}</g>`);
	}
}

export class IconModal extends FuzzySuggestModal<string> {
	constructor(private plugin: NomanotesPlugin, private path: string) {
		super(plugin.app);
		this.setPlaceholder('Pick an icon');
	}

	getItems(): string[] {
		return getIconIds().filter((id) => id.startsWith('tabler-'));
	}

	getItemText(id: string): string {
		return id.replace(/^tabler-/, '');
	}

	renderSuggestion(match: FuzzyMatch<string>, el: HTMLElement) {
		el.addClass('nomanotes-icon-suggestion');
		setIcon(el.createSpan(), match.item);
		super.renderSuggestion(match, el.createSpan());
	}

	onChooseItem(id: string) {
		this.plugin.data.icons[this.path] = id;
		void this.plugin.save();
		this.plugin.paintIcons();
	}
}
