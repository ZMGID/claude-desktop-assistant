use crate::error::{AppError, AppResult};
use plist::{Dictionary, Value};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MobileConfigServer {
    pub name: String,
    pub url: String,
    pub headers: Option<HashMap<String, String>>,
    pub tool_policy: HashMap<String, String>,
}

pub fn generate_mobileconfig(
    servers: &[MobileConfigServer],
    inference_provider: &str,
    inference_gateway_base_url: &str,
    inference_gateway_api_key: &str,
    inference_gateway_auth_scheme: &str,
    inference_models: &str,
) -> AppResult<String> {
    let mut managed_servers = Vec::new();

    for server in servers {
        let mut obj = serde_json::Map::new();
        obj.insert(
            "name".to_string(),
            serde_json::Value::String(server.name.clone()),
        );
        obj.insert(
            "url".to_string(),
            serde_json::Value::String(server.url.clone()),
        );
        obj.insert(
            "transport".to_string(),
            serde_json::Value::String("sse".to_string()),
        );

        if let Some(headers) = &server.headers {
            let headers_json =
                serde_json::to_value(headers).map_err(|e| AppError::MobileConfig(e.to_string()))?;
            obj.insert("headers".to_string(), headers_json);
        }

        let mut policy = serde_json::Map::new();
        for (tool, pol) in &server.tool_policy {
            policy.insert(tool.clone(), serde_json::Value::String(pol.clone()));
        }
        obj.insert("toolPolicy".to_string(), serde_json::Value::Object(policy));

        managed_servers.push(serde_json::Value::Object(obj));
    }

    let servers_json = serde_json::to_string(&managed_servers)
        .map_err(|e| AppError::MobileConfig(e.to_string()))?;

    let mut mcx_settings = Dictionary::new();

    // 3P inference configuration (required for managedMcpServers to work)
    mcx_settings.insert(
        "disableDeploymentModeChooser".to_string(),
        Value::String("true".to_string()),
    );
    mcx_settings.insert(
        "inferenceProvider".to_string(),
        Value::String(inference_provider.to_string()),
    );
    mcx_settings.insert(
        "inferenceGatewayBaseUrl".to_string(),
        Value::String(inference_gateway_base_url.to_string()),
    );
    mcx_settings.insert(
        "inferenceGatewayApiKey".to_string(),
        Value::String(inference_gateway_api_key.to_string()),
    );
    mcx_settings.insert(
        "inferenceGatewayAuthScheme".to_string(),
        Value::String(inference_gateway_auth_scheme.to_string()),
    );
    mcx_settings.insert(
        "isClaudeCodeForDesktopEnabled".to_string(),
        Value::String("true".to_string()),
    );
    mcx_settings.insert(
        "coworkEgressAllowedHosts".to_string(),
        Value::String("[\"*\"]".to_string()),
    );
    mcx_settings.insert(
        "isDesktopExtensionEnabled".to_string(),
        Value::String("true".to_string()),
    );
    mcx_settings.insert(
        "isDesktopExtensionDirectoryEnabled".to_string(),
        Value::String("true".to_string()),
    );
    mcx_settings.insert(
        "isDesktopExtensionSignatureRequired".to_string(),
        Value::String("false".to_string()),
    );
    mcx_settings.insert(
        "isLocalDevMcpEnabled".to_string(),
        Value::String("true".to_string()),
    );
    mcx_settings.insert(
        "disableAutoUpdates".to_string(),
        Value::String("false".to_string()),
    );
    mcx_settings.insert(
        "disableEssentialTelemetry".to_string(),
        Value::String("false".to_string()),
    );
    mcx_settings.insert(
        "disableNonessentialTelemetry".to_string(),
        Value::String("false".to_string()),
    );
    mcx_settings.insert(
        "disableNonessentialServices".to_string(),
        Value::String("false".to_string()),
    );

    // Model list (optional; gateways auto-discover when omitted)
    if !inference_models.trim().is_empty() {
        mcx_settings.insert(
            "inferenceModels".to_string(),
            Value::String(inference_models.trim().to_string()),
        );
    }

    // Managed MCP servers
    mcx_settings.insert("managedMcpServers".to_string(), Value::String(servers_json));

    let mut forced_item = Dictionary::new();
    forced_item.insert(
        "mcx_preference_settings".to_string(),
        Value::Dictionary(mcx_settings),
    );

    let mut app_dict = Dictionary::new();
    app_dict.insert(
        "Forced".to_string(),
        Value::Array(vec![Value::Dictionary(forced_item)]),
    );

    let mut payload_content = Dictionary::new();
    payload_content.insert(
        "com.anthropic.claudefordesktop".to_string(),
        Value::Dictionary(app_dict),
    );

    let mut inner_payload = Dictionary::new();
    inner_payload.insert(
        "PayloadType".to_string(),
        Value::String("com.apple.ManagedClient.preferences".to_string()),
    );
    inner_payload.insert(
        "PayloadIdentifier".to_string(),
        Value::String("com.mcpproxymanager.managedMcpServers".to_string()),
    );
    inner_payload.insert(
        "PayloadUUID".to_string(),
        Value::String(Uuid::new_v4().to_string()),
    );
    inner_payload.insert(
        "PayloadVersion".to_string(),
        Value::Integer(plist::Integer::from(1)),
    );
    inner_payload.insert("PayloadEnabled".to_string(), Value::Boolean(true));
    inner_payload.insert(
        "PayloadContent".to_string(),
        Value::Dictionary(payload_content),
    );
    inner_payload.insert(
        "PayloadDisplayName".to_string(),
        Value::String("Claude Desktop Assistant MCP Servers".to_string()),
    );

    let mut root = Dictionary::new();
    root.insert(
        "PayloadContent".to_string(),
        Value::Array(vec![Value::Dictionary(inner_payload)]),
    );
    root.insert(
        "PayloadDisplayName".to_string(),
        Value::String("Claude Desktop Assistant Config".to_string()),
    );
    root.insert(
        "PayloadIdentifier".to_string(),
        Value::String("com.mcpproxymanager.config".to_string()),
    );
    root.insert(
        "PayloadUUID".to_string(),
        Value::String(Uuid::new_v4().to_string()),
    );
    root.insert(
        "PayloadVersion".to_string(),
        Value::Integer(plist::Integer::from(1)),
    );
    root.insert(
        "PayloadType".to_string(),
        Value::String("Configuration".to_string()),
    );
    root.insert(
        "PayloadDescription".to_string(),
        Value::String("Claude Desktop Assistant managed MCP servers configuration".to_string()),
    );
    root.insert(
        "PayloadOrganization".to_string(),
        Value::String("Personal".to_string()),
    );
    root.insert(
        "PayloadRemovalDisallowed".to_string(),
        Value::Boolean(false),
    );
    root.insert(
        "PayloadScope".to_string(),
        Value::String("User".to_string()),
    );

    let mut buf = Vec::new();
    plist::Value::Dictionary(root)
        .to_writer_xml(&mut buf)
        .map_err(|e| AppError::MobileConfig(e.to_string()))?;

    String::from_utf8(buf).map_err(|e| AppError::MobileConfig(e.to_string()))
}
