import { setIcon } from 'obsidian';
import type { Mark, Verdict } from './study';

export const LABELS: Record<Verdict | Mark, { icon: string; label: string }> = {
	covered: { icon: 'tabler-circle-check', label: 'Covered' },
	partial: { icon: 'tabler-circle-dashed', label: 'Partial' },
	missing: { icon: 'tabler-circle-x', label: 'Missing' },
	misconception: { icon: 'tabler-alert-triangle', label: 'Misconception' },
	got_it: { icon: 'tabler-circle-check', label: 'Correct' },
	missed: { icon: 'tabler-circle-x', label: 'Missed' },
};

export function button(parent: HTMLElement, text: string, onClick: () => unknown, primary = false): HTMLButtonElement {
	const el = parent.createEl('button', { text, cls: primary ? 'nomanotes-button mod-primary' : 'nomanotes-button' });
	el.addEventListener('click', () => void onClick());
	return el;
}

export function iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => unknown): HTMLButtonElement {
	const el = parent.createEl('button', { cls: 'nomanotes-icon-button', attr: { 'aria-label': label } });
	setIcon(el, icon);
	el.addEventListener('click', () => void onClick());
	return el;
}

export function badge(parent: HTMLElement, kind: Verdict | Mark, text?: string): HTMLElement {
	const el = parent.createDiv({ cls: `nomanotes-badge is-${kind}` });
	setIcon(el.createSpan(), LABELS[kind].icon);
	el.createSpan({ text: text ?? LABELS[kind].label });
	return el;
}

export function empty(parent: HTMLElement, text: string) {
	const el = parent.createDiv({ cls: 'nomanotes-empty' });
	setIcon(el.createDiv(), 'nomanotes');
	el.createDiv({ text });
}
