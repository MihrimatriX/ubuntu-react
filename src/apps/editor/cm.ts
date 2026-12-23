// CodeMirror 6 set up like GtkSourceView in GNOME Text Editor: history, search state for our own find bar, and
// compartments for everything that can change while a document is open (language, colors, preferences).
import { defaultKeymap, deleteLine, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import {
  bracketMatching,
  defaultHighlightStyle,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches, search } from "@codemirror/search";
import { Compartment, EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { languageOf } from "./languages";

export const languageSlot = new Compartment();
export const themeSlot = new Compartment();
export const prefsSlot = new Compartment();

export type EditorPrefs = {
  lineNumbers: boolean;
  highlightLine: boolean;
  wrap: boolean;
  rightMargin: boolean;
  spelling: boolean;
  fontSize: number;
  /** Tab inserts a tab character instead of spaces. */
  tabs: boolean;
  indent: number;
};

export const prefsFor = (prefs: EditorPrefs): Extension => [
  prefs.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
  prefs.highlightLine ? highlightActiveLine() : [],
  prefs.wrap ? EditorView.lineWrapping : [],
  EditorState.tabSize.of(prefs.indent),
  indentUnit.of(prefs.tabs ? "\t" : " ".repeat(prefs.indent)),
  EditorView.contentAttributes.of({ spellcheck: String(prefs.spelling) }),
  EditorView.theme({
    "&": { fontSize: `${prefs.fontSize}px` },
    ...(prefs.rightMargin && {
      ".cm-content": {
        backgroundImage:
          "linear-gradient(to right, transparent calc(80ch + 12px), var(--line) calc(80ch + 12px), var(--line) calc(80ch + 13px), transparent calc(80ch + 13px))",
      },
    }),
  }),
];
export const themeFor = (dark: boolean): Extension => [
  EditorView.theme({}, { dark }),
  syntaxHighlighting(dark ? oneDarkHighlightStyle : lightStyle),
];
/** CodeMirror's light colors without its underlined headings. */
const lightStyle = HighlightStyle.define(
  defaultHighlightStyle.specs.map((spec) => ({ ...spec, textDecoration: undefined })),
);

const base = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--view)", color: "var(--fg)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: '"Ubuntu Sans Mono Variable", monospace', lineHeight: "1.5" },
  ".cm-content": { padding: "12px 0", caretColor: "var(--fg)" },
  ".cm-line": { padding: "0 12px" },
  ".cm-cursor": { borderLeftColor: "var(--fg)" },
  ".cm-gutters": { backgroundColor: "var(--window)", color: "var(--fg-dim)", border: "none" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--hover)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    background: "color-mix(in srgb, var(--accent) 35%, transparent)",
  },
  ".cm-searchMatch": { backgroundColor: "rgb(248 228 92 / 0.45)", borderRadius: "3px" },
  ".cm-searchMatch-selected": { backgroundColor: "rgb(230 97 0 / 0.55)" },
  ".cm-panels": { display: "none" },
});

/** Tab with a selection indents its lines; without one it inserts a tab, or spaces up to the next stop. */
function insertIndent(view: EditorView): boolean {
  const { state } = view;
  if (state.selection.ranges.some((range) => !range.empty)) return indentMore(view);
  const unit = state.facet(indentUnit);
  view.dispatch(
    state.changeByRange((range) => {
      const column = range.head - state.doc.lineAt(range.head).from;
      const text = unit === "\t" ? unit : " ".repeat(unit.length - (column % unit.length));
      return { changes: { from: range.head, insert: text }, range: EditorSelection.cursor(range.head + text.length) };
    }),
    { scrollIntoView: true, userEvent: "input" },
  );
  return true;
}

type Hooks = { onUpdate: (view: EditorView, docChanged: boolean) => void; commands: Record<string, () => boolean> };

export function createEditor(
  parent: HTMLElement,
  text: string,
  language: string,
  dark: boolean,
  prefs: EditorPrefs,
  hooks: Hooks,
): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        keymap.of([
          ...Object.entries(hooks.commands).map(([key, run]) => ({ key, run, preventDefault: true })),
          { key: "Mod-d", run: deleteLine, preventDefault: true },
          { key: "Tab", run: insertIndent, shift: indentLess },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        highlightSelectionMatches(),
        // The find bar is ours; an empty panel keeps CodeMirror's match highlighting switched on.
        search({ top: true, createPanel: () => ({ dom: document.createElement("div") }) }),
        base,
        languageSlot.of(languageOf(language)),
        themeSlot.of(themeFor(dark)),
        prefsSlot.of(prefsFor(prefs)),
        EditorView.updateListener.of(
          (update) => (update.docChanged || update.selectionSet) && hooks.onUpdate(update.view, update.docChanged),
        ),
      ],
    }),
  });
}
