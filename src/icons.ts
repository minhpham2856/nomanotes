import { FuzzySuggestModal, getIconIds, setIcon, type FuzzyMatch } from 'obsidian';
import type NomanotesPlugin from './main';

export class IconModal extends FuzzySuggestModal<string> {
	constructor(private plugin: NomanotesPlugin, private path: string) {
		super(plugin.app);
		this.setPlaceholder('Pick an icon');
	}

	getItems(): string[] {
		return getIconIds();
	}

	getItemText(id: string): string {
		return id.replace(/^lucide-/, '');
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
