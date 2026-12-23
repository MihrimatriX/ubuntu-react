// Full-color Yaru icon URLs, bundled from public/yaru-icons. fileIcon() picks the icon for a VFS node by type,
// path and MIME, the way Nautilus asks the icon theme.
import archiveFile from "../../public/yaru-icons/archive-file.webp";
import audioFile from "../../public/yaru-icons/audio-file.webp";
import appCenter from "../../public/yaru-icons/app-center.webp";
import calculator from "../../public/yaru-icons/calculator.webp";
import calendar from "../../public/yaru-icons/calendar.webp";
import characters from "../../public/yaru-icons/characters.webp";
import clocks from "../../public/yaru-icons/clocks.webp";
import cssFile from "../../public/yaru-icons/css-file.webp";
import diskUsage from "../../public/yaru-icons/disk-usage.webp";
import documentViewer from "../../public/yaru-icons/document-viewer.webp";
import files from "../../public/yaru-icons/files.webp";
import camera from "../../public/yaru-icons/camera.webp";
import firefox from "../../public/yaru-icons/firefox.webp";
import libreofficeCalc from "../../public/yaru-icons/libreoffice-calc.webp";
import libreofficeWriter from "../../public/yaru-icons/libreoffice-writer.webp";
import mahjongg from "../../public/yaru-icons/mahjongg.webp";
import maps from "../../public/yaru-icons/maps.webp";
import quadrapassel from "../../public/yaru-icons/quadrapassel.webp";
import rhythmbox from "../../public/yaru-icons/rhythmbox.webp";
import solitaire from "../../public/yaru-icons/solitaire.webp";
import soundRecorder from "../../public/yaru-icons/sound-recorder.webp";
import thunderbird from "../../public/yaru-icons/thunderbird.webp";
import toDo from "../../public/yaru-icons/to-do.webp";
import weather from "../../public/yaru-icons/weather.webp";
import folderDocuments from "../../public/yaru-icons/folder-documents.webp";
import folderDownload from "../../public/yaru-icons/folder-download.webp";
import folderMusic from "../../public/yaru-icons/folder-music.webp";
import folderPictures from "../../public/yaru-icons/folder-pictures.webp";
import folderVideos from "../../public/yaru-icons/folder-videos.webp";
import folder from "../../public/yaru-icons/folder.webp";
import genericFile from "../../public/yaru-icons/generic-file.webp";
import help from "../../public/yaru-icons/help.webp";
import htmlFile from "../../public/yaru-icons/html-file.webp";
import imageFile from "../../public/yaru-icons/image-file.webp";
import imageViewer from "../../public/yaru-icons/image-viewer.webp";
import javascriptFile from "../../public/yaru-icons/javascript-file.webp";
import jsonFile from "../../public/yaru-icons/json-file.webp";
import logs from "../../public/yaru-icons/logs.webp";
import markdownFile from "../../public/yaru-icons/markdown-file.webp";
import mines from "../../public/yaru-icons/mines.webp";
import pdfFile from "../../public/yaru-icons/pdf-file.webp";
import pythonFile from "../../public/yaru-icons/python-file.webp";
import scriptFile from "../../public/yaru-icons/script-file.webp";
import settings from "../../public/yaru-icons/settings.webp";
import softwareUpdater from "../../public/yaru-icons/software-updater.webp";
import sudoku from "../../public/yaru-icons/sudoku.webp";
import systemMonitor from "../../public/yaru-icons/system-monitor.webp";
import terminal from "../../public/yaru-icons/terminal.webp";
import textEditor from "../../public/yaru-icons/text-editor.webp";
import textFile from "../../public/yaru-icons/text-file.webp";
import trashFull from "../../public/yaru-icons/trash-full.webp";
import trash from "../../public/yaru-icons/trash.webp";
import typescriptFile from "../../public/yaru-icons/typescript-file.webp";
import userDesktop from "../../public/yaru-icons/user-desktop.webp";
import userHome from "../../public/yaru-icons/user-home.webp";
import videoFile from "../../public/yaru-icons/video-file.webp";
import videos from "../../public/yaru-icons/videos.webp";
import { entryField, isTrusted } from "../lib/desktopEntry";
import { HOME, TRASH, type FsNode } from "./fs";
import { thumbnailOf } from "./wallpapers";

export const ICONS = {
  "app-center": appCenter,
  "archive-file": archiveFile,
  "audio-file": audioFile,
  calculator,
  calendar,
  camera,
  characters,
  clocks,
  "css-file": cssFile,
  "disk-usage": diskUsage,
  "document-viewer": documentViewer,
  files,
  firefox,
  "folder-documents": folderDocuments,
  "folder-download": folderDownload,
  "folder-music": folderMusic,
  "folder-pictures": folderPictures,
  "folder-videos": folderVideos,
  folder,
  "generic-file": genericFile,
  help,
  "html-file": htmlFile,
  "libreoffice-calc": libreofficeCalc,
  "libreoffice-writer": libreofficeWriter,
  mahjongg,
  maps,
  quadrapassel,
  rhythmbox,
  solitaire,
  "sound-recorder": soundRecorder,
  thunderbird,
  "to-do": toDo,
  weather,
  "image-file": imageFile,
  "image-viewer": imageViewer,
  "javascript-file": javascriptFile,
  "json-file": jsonFile,
  logs,
  "markdown-file": markdownFile,
  mines,
  "pdf-file": pdfFile,
  "python-file": pythonFile,
  "script-file": scriptFile,
  settings,
  "software-updater": softwareUpdater,
  sudoku,
  "system-monitor": systemMonitor,
  terminal,
  "text-editor": textEditor,
  "text-file": textFile,
  "trash-full": trashFull,
  trash,
  "typescript-file": typescriptFile,
  "user-desktop": userDesktop,
  "user-home": userHome,
  "video-file": videoFile,
  videos,
};

const FOLDERS: Record<string, string> = {
  [HOME]: ICONS["user-home"],
  [TRASH]: ICONS.trash,
  [`${HOME}/Desktop`]: ICONS["user-desktop"],
  [`${HOME}/Documents`]: ICONS["folder-documents"],
  [`${HOME}/Downloads`]: ICONS["folder-download"],
  [`${HOME}/Music`]: ICONS["folder-music"],
  [`${HOME}/Pictures`]: ICONS["folder-pictures"],
  [`${HOME}/Videos`]: ICONS["folder-videos"],
};

const TYPES: Record<string, string> = {
  "text/markdown": ICONS["markdown-file"],
  "text/html": ICONS["html-file"],
  "text/css": ICONS["css-file"],
  "text/javascript": ICONS["javascript-file"],
  "text/typescript": ICONS["typescript-file"],
  "text/x-python": ICONS["python-file"],
  "text/x-shellscript": ICONS["script-file"],
  "application/json": ICONS["json-file"],
  "application/pdf": ICONS["pdf-file"],
  "application/zip": ICONS["archive-file"],
  "application/x-desktop": ICONS["text-file"],
  "application/vnd.oasis.opendocument.text": ICONS["libreoffice-writer"],
  "application/vnd.oasis.opendocument.spreadsheet": ICONS["libreoffice-calc"],
};

const FAMILIES: Record<string, string> = {
  text: ICONS["text-file"],
  audio: ICONS["audio-file"],
  video: ICONS["video-file"],
};

export function fileIcon(path: string, node: FsNode): string {
  if (node.type === "dir") return FOLDERS[path] ?? ICONS.folder;
  const mime = node.mime ?? "";
  if (isTrusted(node)) return ICONS[entryField(node, "Icon") as keyof typeof ICONS] ?? ICONS["generic-file"];
  if (mime.startsWith("image/")) return (node.content && thumbnailOf(node.content)) || ICONS["image-file"];
  return TYPES[mime] ?? FAMILIES[mime.split("/")[0]!] ?? ICONS["generic-file"];
}
