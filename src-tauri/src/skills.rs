use crate::error::{AppError, AppResult};
use chrono::{DateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_yaml::Value as YamlValue;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use uuid::Uuid;
use walkdir::WalkDir;

const SKILL_FILENAME: &str = "SKILL.md";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum SkillSource {
    Personal,
    Plugin,
    Claude3pRuntime,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillSummary {
    pub id: String,
    pub slug: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub source: SkillSource,
    pub read_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_name: Option<String>,
    pub root_path: String,
    pub skill_path: String,
    pub file_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillFileEntry {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    pub editable: bool,
    pub binary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillDetail {
    pub id: String,
    pub slug: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub source: SkillSource,
    pub read_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_name: Option<String>,
    pub root_path: String,
    pub skill_path: String,
    #[serde(default)]
    pub warnings: Vec<String>,
    pub files: Vec<SkillFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillGroup {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub skills: Vec<SkillSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillIssue {
    pub id: String,
    pub source: SkillSource,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_name: Option<String>,
    pub title: String,
    pub message: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillsOverview {
    pub personal_root: String,
    pub plugins_root: String,
    pub claude3p_root: String,
    pub personal_skills: Vec<SkillSummary>,
    pub plugin_groups: Vec<SkillGroup>,
    pub claude3p_groups: Vec<SkillGroup>,
    #[serde(default)]
    pub issues: Vec<SkillIssue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditablePersonalSkillFile {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditablePersonalSkill {
    pub slug: String,
    pub files: Vec<EditablePersonalSkillFile>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstalledPluginsFile {
    #[serde(default)]
    plugins: HashMap<String, Vec<InstalledPluginInstall>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstalledPluginInstall {
    install_path: String,
    #[serde(default)]
    last_updated: Option<String>,
    #[serde(default)]
    installed_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct PluginManifest {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeManifest {
    #[serde(default)]
    last_updated: Option<i64>,
    #[serde(default)]
    skills: Vec<RuntimeManifestSkill>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeManifestSkill {
    #[serde(default)]
    skill_id: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
struct SkillFrontmatter {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    description: Option<YamlValue>,
}

#[derive(Debug, Clone)]
struct SkillCandidate {
    group_id: String,
    group_name: String,
    group_description: Option<String>,
    summary: SkillSummary,
    order_key: i64,
}

#[derive(Debug, Clone)]
struct SkillContext {
    source: SkillSource,
    read_only: bool,
    group_name: Option<String>,
    root_path: PathBuf,
    skill_path: PathBuf,
    fallback_name: Option<String>,
    fallback_description: Option<String>,
    updated_at: Option<String>,
}

pub fn get_skills_overview() -> AppResult<SkillsOverview> {
    let personal_root = personal_root_path()?;
    fs::create_dir_all(&personal_root)?;

    let plugins_root = plugins_root_path()?;
    let claude3p_root = claude3p_root_path()?;

    let mut issues = Vec::new();

    let personal_skills = scan_personal_skills(&personal_root, &mut issues)?;
    let plugin_groups = scan_installed_plugin_skills(&plugins_root, &mut issues);
    let claude3p_groups = scan_claude3p_runtime_skills(&claude3p_root, &mut issues);

    Ok(SkillsOverview {
        personal_root: personal_root.to_string_lossy().to_string(),
        plugins_root: plugins_root.to_string_lossy().to_string(),
        claude3p_root: claude3p_root.to_string_lossy().to_string(),
        personal_skills,
        plugin_groups,
        claude3p_groups,
        issues,
    })
}

pub fn get_skill_detail(skill_id: &str) -> AppResult<SkillDetail> {
    let overview = get_skills_overview()?;

    let summary = overview
        .personal_skills
        .iter()
        .chain(
            overview
                .plugin_groups
                .iter()
                .flat_map(|group| group.skills.iter()),
        )
        .chain(
            overview
                .claude3p_groups
                .iter()
                .flat_map(|group| group.skills.iter()),
        )
        .find(|summary| summary.id == skill_id)
        .cloned()
        .ok_or_else(|| AppError::Config(format!("Skill not found: {}", skill_id)))?;

    build_skill_detail(&summary)
}

pub fn upsert_personal_skill(
    previous_slug: Option<&str>,
    skill: EditablePersonalSkill,
) -> AppResult<SkillDetail> {
    let root = personal_root_path()?;
    fs::create_dir_all(&root)?;

    let slug = normalize_slug(&skill.slug)?;
    let previous_slug = previous_slug
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(normalize_slug)
        .transpose()?;

    let files = normalize_skill_files(skill.files)?;
    if !files.iter().any(|file| file.path == SKILL_FILENAME) {
        return Err(AppError::Config(format!(
            "{} is required at the skill root",
            SKILL_FILENAME
        )));
    }

    let target_dir = root.join(&slug);
    if previous_slug.as_deref() != Some(slug.as_str()) && target_dir.exists() {
        return Err(AppError::Config(format!(
            "Personal skill already exists: {}",
            slug
        )));
    }

    let temp_dir = root.join(format!(".tmp-skill-{}", Uuid::new_v4()));
    fs::create_dir_all(&temp_dir)?;

    for file in &files {
        let full_path = temp_dir.join(&file.path);
        if let Some(parent) = full_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(full_path, &file.content)?;
    }

    let existing_dir = previous_slug
        .as_ref()
        .map(|value| root.join(value))
        .filter(|path| path.exists());
    let backup_dir = root.join(format!(".backup-skill-{}", Uuid::new_v4()));

    if let Some(existing_dir) = existing_dir.as_ref() {
        fs::rename(existing_dir, &backup_dir)?;
    }

    if let Err(error) = fs::rename(&temp_dir, &target_dir) {
        if backup_dir.exists() {
            let restore_target = existing_dir.clone().unwrap_or_else(|| target_dir.clone());
            let _ = fs::rename(&backup_dir, restore_target);
        }
        let _ = fs::remove_dir_all(&temp_dir);
        return Err(AppError::Io(error.to_string()));
    }

    if backup_dir.exists() {
        fs::remove_dir_all(&backup_dir)?;
    }

    get_skill_detail(&make_skill_id(
        SkillSource::Personal,
        &target_dir.to_string_lossy(),
    ))
}

pub fn remove_personal_skill(slug: &str) -> AppResult<()> {
    let root = personal_root_path()?;
    let slug = normalize_slug(slug)?;
    let path = root.join(slug);

    if path.exists() {
        fs::remove_dir_all(path)?;
    }

    Ok(())
}

fn scan_personal_skills(root: &Path, issues: &mut Vec<SkillIssue>) -> AppResult<Vec<SkillSummary>> {
    let mut skills = Vec::new();
    let mut entries = fs::read_dir(root)?.flatten().collect::<Vec<_>>();

    entries.sort_by_key(|entry| entry.file_name());

    for entry in entries {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }

        let context = SkillContext {
            source: SkillSource::Personal,
            read_only: false,
            group_name: None,
            root_path: root.to_path_buf(),
            skill_path: path.clone(),
            fallback_name: None,
            fallback_description: None,
            updated_at: None,
        };

        match build_skill_summary(context) {
            Ok(summary) => skills.push(summary),
            Err(error) => issues.push(make_issue(
                SkillSource::Personal,
                None,
                path,
                "Personal skill 无法读取",
                error.to_string(),
            )),
        }
    }

    skills.sort_by(|left, right| left.slug.cmp(&right.slug));
    Ok(skills)
}

fn scan_installed_plugin_skills(root: &Path, issues: &mut Vec<SkillIssue>) -> Vec<SkillGroup> {
    let installed_path = root.join("installed_plugins.json");
    if !installed_path.exists() {
        return Vec::new();
    }

    let installed = match fs::read_to_string(&installed_path)
        .map_err(|error| error.to_string())
        .and_then(|content| {
            serde_json::from_str::<InstalledPluginsFile>(&content)
                .map_err(|error| error.to_string())
        }) {
        Ok(installed) => installed,
        Err(error) => {
            issues.push(make_issue(
                SkillSource::Plugin,
                None,
                installed_path,
                "Installed plugins 清单无法读取",
                error,
            ));
            return Vec::new();
        }
    };

    let mut deduped: HashMap<(String, String), SkillCandidate> = HashMap::new();

    for (plugin_key, installs) in installed.plugins {
        for install in installs {
            let install_path = PathBuf::from(&install.install_path);
            let manifest = load_plugin_manifest(&install_path.join(".claude-plugin/plugin.json"));
            let plugin_name = manifest
                .as_ref()
                .and_then(|value| value.name.clone())
                .unwrap_or_else(|| plugin_key.clone());
            let group_description = manifest.and_then(|value| value.description);
            let order_key = parse_rfc3339_to_millis(
                install
                    .last_updated
                    .as_deref()
                    .or(install.installed_at.as_deref()),
            );

            let skills_dir = install_path.join("skills");
            if !skills_dir.exists() {
                continue;
            }

            let entries = match fs::read_dir(&skills_dir) {
                Ok(entries) => entries.flatten().collect::<Vec<_>>(),
                Err(error) => {
                    issues.push(make_issue(
                        SkillSource::Plugin,
                        Some(plugin_name.clone()),
                        skills_dir,
                        "插件 skills 目录无法读取",
                        error.to_string(),
                    ));
                    continue;
                }
            };

            for entry in entries {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }

                let context = SkillContext {
                    source: SkillSource::Plugin,
                    read_only: true,
                    group_name: Some(plugin_name.clone()),
                    root_path: root.to_path_buf(),
                    skill_path: path.clone(),
                    fallback_name: None,
                    fallback_description: None,
                    updated_at: install
                        .last_updated
                        .clone()
                        .or(install.installed_at.clone()),
                };

                match build_skill_summary(context) {
                    Ok(summary) => {
                        let key = (plugin_key.clone(), summary.slug.clone());
                        let candidate = SkillCandidate {
                            group_id: plugin_key.clone(),
                            group_name: plugin_name.clone(),
                            group_description: group_description.clone(),
                            summary,
                            order_key,
                        };
                        match deduped.get(&key) {
                            Some(existing) if existing.order_key >= candidate.order_key => {}
                            _ => {
                                deduped.insert(key, candidate);
                            }
                        }
                    }
                    Err(error) => issues.push(make_issue(
                        SkillSource::Plugin,
                        Some(plugin_name.clone()),
                        path,
                        "插件 skill 无法读取",
                        error.to_string(),
                    )),
                }
            }
        }
    }

    group_candidates(deduped)
}

fn scan_claude3p_runtime_skills(root: &Path, issues: &mut Vec<SkillIssue>) -> Vec<SkillGroup> {
    let runtime_root = root.join("local-agent-mode-sessions/skills-plugin");
    if !runtime_root.exists() {
        return Vec::new();
    }

    let mut deduped: HashMap<(String, String), SkillCandidate> = HashMap::new();

    for entry in WalkDir::new(&runtime_root)
        .into_iter()
        .flatten()
        .filter(|entry| entry.file_type().is_file() && entry.file_name() == "manifest.json")
    {
        let manifest_path = entry.into_path();
        let plugin_dir = match manifest_path.parent() {
            Some(path) => path.to_path_buf(),
            None => continue,
        };
        let runtime_manifest = match fs::read_to_string(&manifest_path)
            .map_err(|error| error.to_string())
            .and_then(|content| {
                serde_json::from_str::<RuntimeManifest>(&content).map_err(|error| error.to_string())
            }) {
            Ok(manifest) => manifest,
            Err(error) => {
                issues.push(make_issue(
                    SkillSource::Claude3pRuntime,
                    None,
                    manifest_path,
                    "Claude 3p runtime manifest 无法读取",
                    error,
                ));
                continue;
            }
        };

        let plugin_manifest = load_plugin_manifest(&plugin_dir.join(".claude-plugin/plugin.json"));
        let plugin_name = plugin_manifest
            .as_ref()
            .and_then(|value| value.name.clone())
            .unwrap_or_else(|| "Claude 3p Runtime".to_string());
        let group_description = plugin_manifest.and_then(|value| value.description);
        let updated_at = runtime_manifest
            .last_updated
            .and_then(timestamp_millis_to_rfc3339);
        let order_key = runtime_manifest.last_updated.unwrap_or_default();
        let runtime_skill_map = runtime_manifest
            .skills
            .into_iter()
            .filter_map(|skill| {
                skill
                    .skill_id
                    .map(|skill_id| (skill_id, (skill.name, skill.description)))
            })
            .collect::<HashMap<_, _>>();

        let skills_dir = plugin_dir.join("skills");
        if !skills_dir.exists() {
            continue;
        }

        let entries = match fs::read_dir(&skills_dir) {
            Ok(entries) => entries.flatten().collect::<Vec<_>>(),
            Err(error) => {
                issues.push(make_issue(
                    SkillSource::Claude3pRuntime,
                    Some(plugin_name.clone()),
                    skills_dir,
                    "Claude 3p runtime skills 目录无法读取",
                    error.to_string(),
                ));
                continue;
            }
        };

        for skill_entry in entries {
            let path = skill_entry.path();
            if !path.is_dir() {
                continue;
            }

            let skill_slug = path
                .file_name()
                .map(|value| value.to_string_lossy().to_string())
                .unwrap_or_default();
            let (fallback_name, fallback_description) = runtime_skill_map
                .get(&skill_slug)
                .cloned()
                .unwrap_or((None, None));

            let context = SkillContext {
                source: SkillSource::Claude3pRuntime,
                read_only: true,
                group_name: Some(plugin_name.clone()),
                root_path: root.to_path_buf(),
                skill_path: path.clone(),
                fallback_name,
                fallback_description,
                updated_at: updated_at.clone(),
            };

            match build_skill_summary(context) {
                Ok(summary) => {
                    let key = (plugin_name.clone(), summary.slug.clone());
                    let candidate = SkillCandidate {
                        group_id: plugin_name.clone(),
                        group_name: plugin_name.clone(),
                        group_description: group_description.clone(),
                        summary,
                        order_key,
                    };
                    match deduped.get(&key) {
                        Some(existing) if existing.order_key >= candidate.order_key => {}
                        _ => {
                            deduped.insert(key, candidate);
                        }
                    }
                }
                Err(error) => issues.push(make_issue(
                    SkillSource::Claude3pRuntime,
                    Some(plugin_name.clone()),
                    path,
                    "Claude 3p runtime skill 无法读取",
                    error.to_string(),
                )),
            }
        }
    }

    group_candidates(deduped)
}

fn group_candidates(deduped: HashMap<(String, String), SkillCandidate>) -> Vec<SkillGroup> {
    let mut grouped: HashMap<String, SkillGroup> = HashMap::new();

    for candidate in deduped.into_values() {
        grouped
            .entry(candidate.group_id.clone())
            .or_insert_with(|| SkillGroup {
                id: candidate.group_id.clone(),
                name: candidate.group_name.clone(),
                description: candidate.group_description.clone(),
                skills: Vec::new(),
            })
            .skills
            .push(candidate.summary);
    }

    let mut groups = grouped.into_values().collect::<Vec<_>>();
    groups.sort_by(|left, right| left.name.cmp(&right.name));
    for group in &mut groups {
        group
            .skills
            .sort_by(|left, right| left.slug.cmp(&right.slug));
    }

    groups
}

fn build_skill_summary(context: SkillContext) -> AppResult<SkillSummary> {
    let skill_md_path = context.skill_path.join(SKILL_FILENAME);
    if !skill_md_path.exists() {
        return Err(AppError::Config(format!(
            "{} is missing",
            skill_md_path.to_string_lossy()
        )));
    }

    let file_stats = collect_file_stats(&context.skill_path)?;
    let content = fs::read(&skill_md_path)?;
    let content = String::from_utf8(content)
        .map_err(|_| AppError::Config(format!("{} is not valid UTF-8", SKILL_FILENAME)))?;
    let frontmatter = parse_frontmatter(&content);

    let slug = context
        .skill_path
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| context.skill_path.to_string_lossy().to_string());

    let mut warnings = Vec::new();
    let mut name = context.fallback_name.unwrap_or_else(|| slug.clone());
    let mut description = context.fallback_description;

    match frontmatter {
        Ok(Some(frontmatter)) => {
            if let Some(frontmatter_name) = frontmatter.name.map(clean_string) {
                if !frontmatter_name.is_empty() {
                    name = frontmatter_name;
                }
            }

            if let Some(frontmatter_description) = frontmatter
                .description
                .as_ref()
                .and_then(yaml_value_to_string)
                .map(clean_string)
                .filter(|value| !value.is_empty())
            {
                description = Some(frontmatter_description);
            }
        }
        Ok(None) => {}
        Err(error) => warnings.push(error),
    }

    Ok(SkillSummary {
        id: make_skill_id(context.source, &context.skill_path.to_string_lossy()),
        slug,
        name,
        description,
        source: context.source,
        read_only: context.read_only,
        group_name: context.group_name,
        root_path: context.root_path.to_string_lossy().to_string(),
        skill_path: context.skill_path.to_string_lossy().to_string(),
        file_count: file_stats.file_count,
        updated_at: context.updated_at.or(file_stats.updated_at),
        warnings,
    })
}

fn build_skill_detail(summary: &SkillSummary) -> AppResult<SkillDetail> {
    let skill_path = PathBuf::from(&summary.skill_path);
    let mut warnings = summary.warnings.clone();
    let mut files = Vec::new();

    for entry in WalkDir::new(&skill_path)
        .sort_by_file_name()
        .into_iter()
        .flatten()
        .filter(|entry| entry.file_type().is_file())
    {
        let path = entry.path();
        if should_ignore_file(path) {
            continue;
        }

        let relative = match path.strip_prefix(&skill_path) {
            Ok(relative) => relative.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };

        let bytes = fs::read(path)?;
        match String::from_utf8(bytes) {
            Ok(content) => files.push(SkillFileEntry {
                path: relative,
                content: Some(content),
                editable: !summary.read_only,
                binary: false,
            }),
            Err(_) => {
                warnings.push(format!("{} 不是 UTF-8 文本，将以只读占位展示", relative));
                files.push(SkillFileEntry {
                    path: relative,
                    content: None,
                    editable: false,
                    binary: true,
                });
            }
        }
    }

    files.sort_by(|left, right| compare_skill_paths(&left.path, &right.path));

    Ok(SkillDetail {
        id: summary.id.clone(),
        slug: summary.slug.clone(),
        name: summary.name.clone(),
        description: summary.description.clone(),
        source: summary.source,
        read_only: summary.read_only,
        group_name: summary.group_name.clone(),
        root_path: summary.root_path.clone(),
        skill_path: summary.skill_path.clone(),
        warnings,
        files,
    })
}

fn collect_file_stats(skill_path: &Path) -> AppResult<FileStats> {
    let mut file_count = 0usize;
    let mut latest = None;

    for entry in WalkDir::new(skill_path).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();
        if should_ignore_file(path) {
            continue;
        }

        file_count += 1;
        if let Ok(metadata) = fs::metadata(path) {
            if let Ok(modified) = metadata.modified() {
                let modified: DateTime<Utc> = modified.into();
                if latest.map(|current| modified > current).unwrap_or(true) {
                    latest = Some(modified);
                }
            }
        }
    }

    Ok(FileStats {
        file_count,
        updated_at: latest.map(|value| value.to_rfc3339()),
    })
}

fn normalize_skill_files(
    files: Vec<EditablePersonalSkillFile>,
) -> AppResult<Vec<NormalizedSkillFile>> {
    let mut normalized = Vec::new();
    let mut seen = HashSet::new();

    for file in files {
        let path = normalize_relative_path(&file.path)?;
        if !seen.insert(path.clone()) {
            return Err(AppError::Config(format!("Duplicate file path: {}", path)));
        }

        normalized.push(NormalizedSkillFile {
            path,
            content: file.content,
        });
    }

    if normalized.is_empty() {
        return Err(AppError::Config(
            "A personal skill must contain at least one file".to_string(),
        ));
    }

    Ok(normalized)
}

fn normalize_relative_path(path: &str) -> AppResult<String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::Config("File path cannot be empty".to_string()));
    }

    let mut parts = Vec::new();
    for component in Path::new(trimmed).components() {
        match component {
            Component::Normal(value) => parts.push(value.to_string_lossy().to_string()),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(AppError::Config(format!(
                    "Illegal file path outside skill directory: {}",
                    path
                )))
            }
        }
    }

    if parts.is_empty() {
        return Err(AppError::Config("File path cannot be empty".to_string()));
    }

    Ok(parts.join("/"))
}

fn normalize_slug(slug: &str) -> AppResult<String> {
    let trimmed = slug.trim();
    if trimmed.is_empty() {
        return Err(AppError::Config("Skill slug cannot be empty".to_string()));
    }

    let path = Path::new(trimmed);
    let mut components = path.components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(value)), None) => Ok(value.to_string_lossy().to_string()),
        _ => Err(AppError::Config(format!("Illegal skill slug: {}", slug))),
    }
}

fn parse_frontmatter(content: &str) -> Result<Option<SkillFrontmatter>, String> {
    let mut lines = content.lines();
    match lines.next() {
        Some(line) if line.trim() == "---" => {}
        _ => return Ok(None),
    }

    let mut yaml = String::new();
    let mut found_closing = false;
    for line in lines {
        if line.trim() == "---" {
            found_closing = true;
            break;
        }
        yaml.push_str(line);
        yaml.push('\n');
    }

    if !found_closing {
        return Err("Frontmatter 起始后缺少结束分隔线 ---".to_string());
    }

    serde_yaml::from_str::<SkillFrontmatter>(&yaml)
        .map(Some)
        .map_err(|error| format!("Frontmatter 解析失败: {}", error))
}

fn yaml_value_to_string(value: &YamlValue) -> Option<String> {
    match value {
        YamlValue::String(value) => Some(value.clone()),
        YamlValue::Number(value) => Some(value.to_string()),
        YamlValue::Bool(value) => Some(value.to_string()),
        _ => None,
    }
}

fn clean_string(value: String) -> String {
    value.trim().replace("\r\n", "\n")
}

fn load_plugin_manifest(path: &Path) -> Option<PluginManifest> {
    let content = fs::read_to_string(path).ok()?;
    serde_json::from_str::<PluginManifest>(&content).ok()
}

fn parse_rfc3339_to_millis(value: Option<&str>) -> i64 {
    value
        .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
        .map(|value| value.timestamp_millis())
        .unwrap_or_default()
}

fn timestamp_millis_to_rfc3339(value: i64) -> Option<String> {
    Utc.timestamp_millis_opt(value)
        .single()
        .map(|value| value.to_rfc3339())
}

fn compare_skill_paths(left: &str, right: &str) -> std::cmp::Ordering {
    let left_is_root_skill = left == SKILL_FILENAME;
    let right_is_root_skill = right == SKILL_FILENAME;

    match (left_is_root_skill, right_is_root_skill) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => left.cmp(right),
    }
}

fn should_ignore_file(path: &Path) -> bool {
    matches!(
        path.file_name().and_then(|value| value.to_str()),
        Some(".DS_Store")
    )
}

fn make_issue(
    source: SkillSource,
    group_name: Option<String>,
    path: impl AsRef<Path>,
    title: impl Into<String>,
    message: impl Into<String>,
) -> SkillIssue {
    let path = path.as_ref().to_string_lossy().to_string();
    SkillIssue {
        id: format!("{:?}:{}", source, path),
        source,
        group_name,
        title: title.into(),
        message: message.into(),
        path,
    }
}

fn make_skill_id(source: SkillSource, skill_path: &str) -> String {
    format!("{}:{}", skill_source_tag(source), skill_path)
}

fn skill_source_tag(source: SkillSource) -> &'static str {
    match source {
        SkillSource::Personal => "personal",
        SkillSource::Plugin => "plugin",
        SkillSource::Claude3pRuntime => "claude3p_runtime",
    }
}

fn personal_root_path() -> AppResult<PathBuf> {
    dirs::home_dir()
        .map(|home| home.join(".claude/skills"))
        .ok_or_else(|| AppError::Config("Could not resolve ~/.claude/skills".to_string()))
}

fn plugins_root_path() -> AppResult<PathBuf> {
    dirs::home_dir()
        .map(|home| home.join(".claude/plugins"))
        .ok_or_else(|| AppError::Config("Could not resolve ~/.claude/plugins".to_string()))
}

fn claude3p_root_path() -> AppResult<PathBuf> {
    dirs::home_dir()
        .map(|home| home.join("Library/Application Support/Claude-3p"))
        .ok_or_else(|| AppError::Config("Could not resolve Claude 3p root directory".to_string()))
}

#[derive(Debug, Clone)]
struct FileStats {
    file_count: usize,
    updated_at: Option<String>,
}

#[derive(Debug, Clone)]
struct NormalizedSkillFile {
    path: String,
    content: String,
}
