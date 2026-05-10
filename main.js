const { Notice, Plugin, PluginSettingTab, Setting } = require("obsidian");
const zlib = require("zlib");

const DEFAULT_SETTINGS = {
  sourceDir: "source_docs",
  songsDir: "songs",
  autoWatch: false,
  watchIntervalSeconds: 5,
};

const TEXT_EXTENSIONS = new Set(["txt", "url"]);
const ASSET_EXTENSIONS = new Set(["mp3", "mp4", "png", "jpg", "jpeg"]);
const SUPPORTED_EXTENSIONS = new Set([...TEXT_EXTENSIONS, ...ASSET_EXTENSIONS]);
const ZIP_EXTENSION = "zip";
const SOURCE_URL_PATTERN = /https?:\/\/[^\s<>"')]+/;
const TITLE_PATTERN = /^\s*title\s*:\s*(.+?)\s*$/im;
const INVALID_WINDOWS_CHARS = /[<>:"/\\|?*]/g;
const ASSET_SUFFIX_PATTERNS = [
  /\s*\(\d+\)$/i,
  /\s*\[\d+\]$/i,
  /[ _-]+copy$/i,
  /[ _-]+preview$/i,
  /[ _-]+youtube$/i,
  /[ _-]+short$/i,
  /[ _-]+video$/i,
  /[ _-]+frame$/i,
  /[ _-]+cover$/i,
  /[ _-]+thumbnail$/i,
  /[ _-]+thumb$/i,
  /[ _-]+ok[ _-]*standby$/i,
  /[ _-]+loop[ _-]*\d+s?$/i,
];

module.exports = class MusicManager extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.status = this.addStatusBarItem();
    this.status.setText("Music idle");

    this.addRibbonIcon("music", "Import music assets", () => this.importMusicAssets());
    this.addCommand({
      id: "import-music-assets",
      name: "Import music assets",
      callback: () => this.importMusicAssets(),
    });
    this.addCommand({
      id: "toggle-music-auto-watch",
      name: "Toggle music auto watch",
      callback: async () => {
        this.settings.autoWatch = !this.settings.autoWatch;
        await this.saveSettings();
        this.refreshWatcher();
        new Notice(`Music auto watch: ${this.settings.autoWatch ? "on" : "off"}`);
      },
    });

    this.addSettingTab(new MusicManagerSettingTab(this.app, this));
    this.refreshWatcher();
  }

  onunload() {
    this.clearWatcher();
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  refreshWatcher() {
    this.clearWatcher();
    if (!this.settings.autoWatch) return;

    const intervalMs = Math.max(2, Number(this.settings.watchIntervalSeconds) || 5) * 1000;
    this.watchTimer = window.setInterval(() => this.importMusicAssets({ quiet: true }), intervalMs);
    this.registerInterval(this.watchTimer);
  }

  clearWatcher() {
    if (this.watchTimer) {
      window.clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
  }

  async importMusicAssets(options = {}) {
    try {
      this.status.setText("Music importing...");
      await this.ensureFolder(this.settings.sourceDir);
      await this.ensureFolder(this.settings.songsDir);

      const extracted = await this.extractZipArchives();
      const files = await this.getSourceFiles();
      if (!files.length) {
        this.status.setText("Music idle");
        if (!options.quiet) new Notice(extracted ? `Extracted ${extracted} file(s), but no music source files found.` : "No music source files found.");
        return;
      }

      const groups = this.groupFilesByStem(files);
      let created = 0;
      let updated = 0;
      let moved = 0;

      for (const group of groups.values()) {
        const result = await this.importGroup(group);
        created += result.created ? 1 : 0;
        updated += result.updated ? 1 : 0;
        moved += result.moved;
      }

      this.status.setText(`Music: ${created} created, ${updated} updated`);
      new Notice(`Music import complete: ${created} created, ${updated} updated, ${moved} assets moved${extracted ? `, ${extracted} extracted` : ""}.`);
    } catch (error) {
      console.error(error);
      this.status.setText("Music error");
      new Notice(`Music import failed: ${error.message}`);
    }
  }

  async getSourceFiles() {
    const sourcePrefix = this.normalizeFolder(this.settings.sourceDir);
    return this.app.vault
      .getFiles()
      .filter((file) => file.path.startsWith(`${sourcePrefix}/`) && this.isSupportedFile(file))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  isSupportedFile(file) {
    return SUPPORTED_EXTENSIONS.has(file.extension.toLowerCase());
  }

  async extractZipArchives() {
    const sourcePrefix = this.normalizeFolder(this.settings.sourceDir);
    const zipFiles = this.app.vault
      .getFiles()
      .filter((file) => file.path.startsWith(`${sourcePrefix}/`) && file.extension.toLowerCase() === ZIP_EXTENSION)
      .sort((a, b) => a.path.localeCompare(b.path));

    let extracted = 0;
    for (const zipFile of zipFiles) {
      const archive = Buffer.from(await this.app.vault.readBinary(zipFile));
      const entries = this.readZipEntries(archive);
      let extractedFromArchive = 0;

      for (const entry of entries) {
        if (entry.isDirectory) continue;

        const fileName = this.safeZipEntryName(entry.name);
        const extension = this.extensionFromName(fileName);
        if (!fileName || !SUPPORTED_EXTENSIONS.has(extension)) continue;

        const destination = await this.nextAvailablePath(`${sourcePrefix}/${fileName}`);
        await this.app.vault.createBinary(destination, entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.data.byteLength));
        extracted += 1;
        extractedFromArchive += 1;
      }

      if (extractedFromArchive) {
        await this.app.vault.delete(zipFile);
      }
    }

    return extracted;
  }

  readZipEntries(buffer) {
    const eocdOffset = this.findEndOfCentralDirectory(buffer);
    if (eocdOffset < 0) throw new Error("ZIP end record was not found.");

    const entryCount = buffer.readUInt16LE(eocdOffset + 10);
    const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
    const entries = [];
    let offset = centralDirectoryOffset;

    for (let index = 0; index < entryCount; index += 1) {
      if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Invalid ZIP central directory.");

      const flags = buffer.readUInt16LE(offset + 8);
      const compressionMethod = buffer.readUInt16LE(offset + 10);
      const compressedSize = buffer.readUInt32LE(offset + 20);
      const fileNameLength = buffer.readUInt16LE(offset + 28);
      const extraLength = buffer.readUInt16LE(offset + 30);
      const commentLength = buffer.readUInt16LE(offset + 32);
      const localHeaderOffset = buffer.readUInt32LE(offset + 42);
      const nameBuffer = buffer.subarray(offset + 46, offset + 46 + fileNameLength);
      const name = this.decodeZipName(nameBuffer, flags);
      const data = this.readZipEntryData(buffer, localHeaderOffset, compressedSize, compressionMethod);

      entries.push({ name, data, isDirectory: name.endsWith("/") || name.endsWith("\\") });
      offset += 46 + fileNameLength + extraLength + commentLength;
    }

    return entries;
  }

  readZipEntryData(buffer, localHeaderOffset, compressedSize, compressionMethod) {
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) throw new Error("Invalid ZIP local header.");

    const fileNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const extraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataOffset = localHeaderOffset + 30 + fileNameLength + extraLength;
    const compressed = buffer.subarray(dataOffset, dataOffset + compressedSize);

    if (compressionMethod === 0) return compressed;
    if (compressionMethod === 8) return zlib.inflateRawSync(compressed);
    throw new Error(`Unsupported ZIP compression method: ${compressionMethod}`);
  }

  findEndOfCentralDirectory(buffer) {
    for (let offset = buffer.length - 22; offset >= 0; offset -= 1) {
      if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
    }
    return -1;
  }

  decodeZipName(nameBuffer, flags) {
    if (flags & 0x0800) return nameBuffer.toString("utf8");
    try {
      return new TextDecoder("shift_jis").decode(nameBuffer);
    } catch (error) {
      return nameBuffer.toString("utf8");
    }
  }

  safeZipEntryName(name) {
    const normalized = name.replace(/\\/g, "/").split("/").filter(Boolean).pop() || "";
    const dotIndex = normalized.lastIndexOf(".");
    if (dotIndex < 0) return this.sanitizeTitle(normalized);
    return this.sanitizeTitle(normalized.slice(0, dotIndex)) + normalized.slice(dotIndex);
  }

  extensionFromName(name) {
    const index = name.lastIndexOf(".");
    return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
  }

  async nextAvailablePath(path) {
    if (!this.app.vault.getAbstractFileByPath(path)) return path;

    const slashIndex = path.lastIndexOf("/");
    const folder = slashIndex >= 0 ? path.slice(0, slashIndex + 1) : "";
    const name = slashIndex >= 0 ? path.slice(slashIndex + 1) : path;
    const dotIndex = name.lastIndexOf(".");
    const stem = dotIndex >= 0 ? name.slice(0, dotIndex) : name;
    const extension = dotIndex >= 0 ? name.slice(dotIndex) : "";

    let index = 2;
    let candidate = `${folder}${stem} (${index})${extension}`;
    while (this.app.vault.getAbstractFileByPath(candidate)) {
      index += 1;
      candidate = `${folder}${stem} (${index})${extension}`;
    }
    return candidate;
  }

  groupFilesByStem(files) {
    const groups = new Map();
    for (const file of files) {
      const key = this.canonicalSongKey(file);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(file);
    }
    return groups;
  }

  async importGroup(files) {
    const title = await this.chooseSongTitle(files);
    const sourceUrl = await this.findSourceUrl(files);
    const assetNames = await this.moveAssets(files);
    const noteResult = await this.createOrUpdateSongNote(title, sourceUrl, assetNames);
    await this.cleanupTextSources(files);
    return { ...noteResult, moved: assetNames.length };
  }

  async chooseSongTitle(files) {
    for (const file of files) {
      if (!TEXT_EXTENSIONS.has(file.extension.toLowerCase())) continue;
      const title = this.extractTitleFromText(await this.app.vault.cachedRead(file));
      if (title) return title;
    }
    return this.titleFromFilename(files[0]);
  }

  async findSourceUrl(files) {
    for (const file of files) {
      if (!TEXT_EXTENSIONS.has(file.extension.toLowerCase())) continue;
      const match = (await this.app.vault.cachedRead(file)).match(SOURCE_URL_PATTERN);
      if (match) return match[0];
    }
    return "";
  }

  async moveAssets(files) {
    const songsDir = this.normalizeFolder(this.settings.songsDir);
    const movedAssetNames = [];

    for (const file of files) {
      if (!ASSET_EXTENSIONS.has(file.extension.toLowerCase())) continue;
      const destination = `${songsDir}/${file.name}`;
      movedAssetNames.push(file.name);
      if (this.app.vault.getAbstractFileByPath(destination)) continue;
      await this.app.fileManager.renameFile(file, destination);
    }

    return movedAssetNames;
  }

  async cleanupTextSources(files) {
    for (const file of files) {
      if (TEXT_EXTENSIONS.has(file.extension.toLowerCase())) {
        await this.app.vault.delete(file);
      }
    }
  }

  async createOrUpdateSongNote(title, sourceUrl, assetNames) {
    const songsDir = this.normalizeFolder(this.settings.songsDir);
    const notePath = `${songsDir}/${title}.md`;
    const existing = this.app.vault.getAbstractFileByPath(notePath);

    if (existing) {
      const markdown = await this.app.vault.read(existing);
      const updated = this.updateExistingMarkdown(markdown, sourceUrl, assetNames);
      if (updated !== markdown) {
        await this.app.vault.modify(existing, updated);
        return { created: false, updated: true };
      }
      return { created: false, updated: false };
    }

    await this.app.vault.create(notePath, this.buildMarkdown(title, sourceUrl, assetNames));
    return { created: true, updated: false };
  }

  updateExistingMarkdown(markdown, sourceUrl, assetNames) {
    let updated = markdown;
    if (sourceUrl) {
      if (/^source_url:\s*$/m.test(updated)) {
        updated = updated.replace(/^source_url:\s*$/m, `source_url: ${sourceUrl}`);
      } else if (!/^source_url:\s*/m.test(updated)) {
        updated = updated.replace(/^youtube:/m, `source_url: ${sourceUrl}\nyoutube:`);
      }
      updated = updated.replace(/^- Source:\s*$/m, `- Source: ${sourceUrl}`);
    }

    const missingLines = assetNames
      .map((name) => `![[${name}]]`)
      .filter((line) => !updated.includes(line));

    if (!missingLines.length) return updated;
    return this.appendToMaterials(updated, missingLines);
  }

  appendToMaterials(markdown, lines) {
    const materialHeading = markdown.includes("## 素材") ? "## 素材" : "## 邏譚・";
    const memoHeading = markdown.includes("## メモ") ? "## メモ" : "## 繝｡繝｢";
    if (markdown.includes(materialHeading) && markdown.includes(memoHeading)) {
      const [beforeMaterial, rest] = markdown.split(materialHeading);
      const [materialBody, afterMaterial] = rest.split(memoHeading);
      return `${beforeMaterial}${materialHeading}${materialBody.trimEnd()}\n${lines.join("\n")}\n\n${memoHeading}${afterMaterial}`;
    }
    return `${markdown.trimEnd()}\n\n${materialHeading}\n${lines.join("\n")}\n`;
  }

  buildMarkdown(title, sourceUrl, assetNames) {
    const created = window.moment ? window.moment().format("YYYY-MM-DD") : new Date().toISOString().slice(0, 10);
    const materialLines = assetNames.map((name) => `![[${name}]]`).join("\n");
    return `---\ntitle: ${title}\ngenre:\nstatus: draft\ncreated: ${created}\nsource_url: ${sourceUrl}\nyoutube:\nnote_article:\n---\n\n# ${title}\n\n## リンク\n- Source: ${sourceUrl || ""}\n\n## 素材\n${materialLines}\n\n## メモ\n-\n`;
  }

  extractTitleFromText(text) {
    const match = text.match(TITLE_PATTERN);
    return match ? this.sanitizeTitle(match[1]) : "";
  }

  canonicalSongKey(file) {
    return this.titleFromFilename(file).toLocaleLowerCase();
  }

  titleFromFilename(file) {
    let title = file.basename;
    let changed = true;
    while (changed) {
      changed = false;
      for (const pattern of ASSET_SUFFIX_PATTERNS) {
        const next = title.replace(pattern, "");
        if (next !== title) {
          title = next;
          changed = true;
        }
      }
    }
    return this.sanitizeTitle(title.replace(/[_-]+/g, " "));
  }

  sanitizeTitle(title) {
    const cleaned = title.replace(INVALID_WINDOWS_CHARS, "_").replace(/\s+/g, " ").trim().replace(/[. ]+$/g, "");
    return cleaned || "Untitled";
  }

  async ensureFolder(path) {
    const normalized = this.normalizeFolder(path);
    if (!this.app.vault.getAbstractFileByPath(normalized)) {
      await this.app.vault.createFolder(normalized);
    }
  }

  normalizeFolder(path) {
    return String(path || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") || "source_docs";
  }
};

class MusicManagerSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "OK Standby Jukebox" });

    new Setting(containerEl)
      .setName("Source folder")
      .setDesc("Files dropped here are imported.")
      .addText((text) =>
        text
          .setPlaceholder("source_docs")
          .setValue(this.plugin.settings.sourceDir)
          .onChange(async (value) => {
            this.plugin.settings.sourceDir = value.trim() || DEFAULT_SETTINGS.sourceDir;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Songs folder")
      .setDesc("Song notes and assets are stored here.")
      .addText((text) =>
        text
          .setPlaceholder("songs")
          .setValue(this.plugin.settings.songsDir)
          .onChange(async (value) => {
            this.plugin.settings.songsDir = value.trim() || DEFAULT_SETTINGS.songsDir;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Auto watch")
      .setDesc("Automatically import when supported files appear.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoWatch).onChange(async (value) => {
          this.plugin.settings.autoWatch = value;
          await this.plugin.saveSettings();
          this.plugin.refreshWatcher();
        }),
      );

    new Setting(containerEl)
      .setName("Watch interval")
      .setDesc("Seconds between source folder checks.")
      .addText((text) =>
        text
          .setPlaceholder("5")
          .setValue(String(this.plugin.settings.watchIntervalSeconds))
          .onChange(async (value) => {
            this.plugin.settings.watchIntervalSeconds = Math.max(2, Number(value) || DEFAULT_SETTINGS.watchIntervalSeconds);
            await this.plugin.saveSettings();
            this.plugin.refreshWatcher();
          }),
      );

    const note = containerEl.createDiv({ cls: "ok-standby-jukebox-setting-note" });
    note.setText("Use the ribbon music icon or the command palette command: Import music assets.");
  }
}
