// The document types Text Editor highlights, picked from the file's name or by hand in the status bar.
import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { c, cpp, csharp, java, kotlin } from "@codemirror/legacy-modes/mode/clike";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { go } from "@codemirror/legacy-modes/mode/go";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { perl } from "@codemirror/legacy-modes/mode/perl";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { xml } from "@codemirror/legacy-modes/mode/xml";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import type { Extension } from "@codemirror/state";
import { basename, extension } from "../../os/fs";

type Language = {
  label: string;
  /** Extensions and whole file names, in lower case. */ files: string[];
  load: () => Extension;
};
const stream = (label: string, files: string[], mode: StreamParser<unknown>): Language => ({
  label,
  files,
  load: () => StreamLanguage.define(mode),
});

export const PLAIN = "Plain Text";
export const LANGUAGES: Language[] = [
  { label: PLAIN, files: [], load: () => [] },
  stream("C", ["c", "h"], c as StreamParser<unknown>),
  stream("C#", ["cs"], csharp as StreamParser<unknown>),
  stream("C++", ["cpp", "cc", "cxx", "hpp"], cpp as StreamParser<unknown>),
  { label: "CSS", files: ["css"], load: css },
  stream("Diff", ["diff", "patch"], diff as StreamParser<unknown>),
  stream("Dockerfile", ["dockerfile"], dockerFile as StreamParser<unknown>),
  stream("Go", ["go"], go as StreamParser<unknown>),
  { label: "HTML", files: ["html", "htm"], load: () => html() },
  stream(
    ".ini",
    ["ini", "conf", "desktop", "properties", "os-release", ".editorconfig"],
    properties as StreamParser<unknown>,
  ),
  stream("Java", ["java"], java as StreamParser<unknown>),
  { label: "JavaScript", files: ["js", "jsx", "mjs", "cjs"], load: () => javascript({ jsx: true }) },
  { label: "JSON", files: ["json"], load: json },
  stream("Kotlin", ["kt"], kotlin as StreamParser<unknown>),
  stream("Lua", ["lua"], lua as StreamParser<unknown>),
  { label: "Markdown", files: ["md", "markdown"], load: () => markdown() },
  stream("Perl", ["pl"], perl as StreamParser<unknown>),
  { label: "Python", files: ["py"], load: python },
  stream("Ruby", ["rb"], ruby as StreamParser<unknown>),
  stream("Rust", ["rs"], rust as StreamParser<unknown>),
  stream("sh", ["sh", "bash", ".bashrc", ".profile", ".bash_aliases", ".bash_logout"], shell as StreamParser<unknown>),
  stream("SQL", ["sql"], standardSQL as StreamParser<unknown>),
  stream("TOML", ["toml"], toml as StreamParser<unknown>),
  { label: "TypeScript", files: ["ts", "tsx"], load: () => javascript({ typescript: true, jsx: true }) },
  stream("XML", ["xml", "svg"], xml as StreamParser<unknown>),
  stream("YAML", ["yml", "yaml"], yaml as StreamParser<unknown>),
];

export const languageName = (path: string | null): string => {
  if (!path) return PLAIN;
  const name = basename(path).toLowerCase();
  return LANGUAGES.find(({ files }) => files.includes(name) || files.includes(extension(path)))?.label ?? PLAIN;
};
export const languageOf = (label: string): Extension =>
  LANGUAGES.find((language) => language.label === label)?.load() ?? [];
