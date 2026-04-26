use crate::error::{AppError, AppResult};
use rcgen::{BasicConstraints, CertificateParams, DnType, IsCa, KeyPair};
use std::fs;
use std::path::{Path, PathBuf};
use x509_parser::{
    pem::parse_x509_pem,
    prelude::{FromDer, X509Certificate},
};

pub const APP_DISPLAY_NAME: &str = "Claude Desktop Assistant";
pub const ROOT_CA_COMMON_NAME: &str = "Claude Desktop Assistant Root CA";

pub fn get_cert_dir() -> AppResult<PathBuf> {
    let dir = dirs::data_local_dir()
        .ok_or_else(|| AppError::Io("Could not find local data dir".to_string()))?
        .join("mcp-proxy-manager")
        .join("certs");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn ensure_root_ca() -> AppResult<(PathBuf, PathBuf)> {
    let cert_dir = get_cert_dir()?;
    let ca_cert_path = cert_dir.join("root-ca.crt");
    let ca_key_path = cert_dir.join("root-ca.key");

    if ca_cert_path.exists() && ca_key_path.exists() {
        if root_ca_matches_brand(&ca_cert_path)? {
            return Ok((ca_cert_path, ca_key_path));
        }

        rotate_root_ca(&cert_dir)?;
    } else if ca_cert_path.exists() || ca_key_path.exists() {
        rotate_root_ca(&cert_dir)?;
    }

    let mut params = CertificateParams::new(Vec::new())?;
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    params
        .distinguished_name
        .push(DnType::CommonName, ROOT_CA_COMMON_NAME);
    params
        .distinguished_name
        .push(DnType::OrganizationName, APP_DISPLAY_NAME);

    let key_pair = KeyPair::generate()?;
    let cert = params.self_signed(&key_pair)?;

    fs::write(&ca_cert_path, cert.pem())?;
    fs::write(&ca_key_path, key_pair.serialize_pem())?;

    Ok((ca_cert_path, ca_key_path))
}

pub fn generate_server_cert(server_id: &str) -> AppResult<(PathBuf, PathBuf)> {
    let cert_dir = get_cert_dir()?;
    let (ca_cert_path, ca_key_path) = ensure_root_ca()?;

    let cert_path = cert_dir.join(format!("{}.crt", server_id));
    let key_path = cert_dir.join(format!("{}.key", server_id));

    if cert_path.exists() && key_path.exists() {
        return Ok((cert_path, key_path));
    }

    let ca_key_pem = fs::read_to_string(&ca_key_path)?;
    let ca_cert_pem = fs::read_to_string(&ca_cert_path)?;

    let ca_key = KeyPair::from_pem(&ca_key_pem)?;
    let ca_params = CertificateParams::from_ca_cert_pem(&ca_cert_pem)?;
    let ca_cert = ca_params.self_signed(&ca_key)?;

    let mut params =
        CertificateParams::new(vec!["127.0.0.1".to_string(), "localhost".to_string()])?;
    params
        .distinguished_name
        .push(DnType::CommonName, format!("mcp-proxy-{}", server_id));

    let key_pair = KeyPair::generate()?;
    let cert = params.signed_by(&key_pair, &ca_cert, &ca_key)?;

    fs::write(&cert_path, cert.pem())?;
    fs::write(&key_path, key_pair.serialize_pem())?;

    Ok((cert_path, key_path))
}

pub fn get_ca_cert_path() -> AppResult<PathBuf> {
    let cert_dir = get_cert_dir()?;
    Ok(cert_dir.join("root-ca.crt"))
}

fn root_ca_matches_brand(cert_path: &Path) -> AppResult<bool> {
    let cert_bytes = fs::read(cert_path)?;
    let (_, pem) = parse_x509_pem(&cert_bytes)
        .map_err(|error| AppError::Cert(format!("Failed to parse root CA PEM: {}", error)))?;
    let (_, cert) = X509Certificate::from_der(&pem.contents).map_err(|error| {
        AppError::Cert(format!(
            "Failed to parse root CA certificate contents: {}",
            error
        ))
    })?;
    let subject = cert.subject().to_string();

    Ok(subject.contains(ROOT_CA_COMMON_NAME) && subject.contains(APP_DISPLAY_NAME))
}

fn rotate_root_ca(cert_dir: &Path) -> AppResult<()> {
    for entry in fs::read_dir(cert_dir)? {
        let path = entry?.path();
        if !path.is_file() {
            continue;
        }

        match path.extension().and_then(|extension| extension.to_str()) {
            Some("crt") | Some("key") => fs::remove_file(path)?,
            _ => {}
        }
    }

    Ok(())
}
