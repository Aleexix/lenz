//! Integración DPA: los tickets de la base Data & DPA de BCM (TeamDesk), para el Tablero.
//!
//! Solo lectura: un GET a `select.json` de la tabla `Ticket` con el token bearer del analista.
//! El filtro `[RESPONSABLE] = User()` deja solo los tickets del dueño del token, así cada uno ve
//! los suyos. El token llega en cada pedido y no se escribe en ningún log.

use std::sync::OnceLock;
use std::time::Duration;

use lenz_protocol::{DpaError, DpaFetch, DpaTicket};
use serde_json::Value;

/// `select.json` de la tabla `Ticket` (id 1554496) de la base 98402, en BCM Belltech.
const API_URL: &str = "https://belltech.teamdesk.net/secure/api/v2/98402/Ticket/select.json";

/// Las columnas que muestra el Tablero. Pedir pocas evita los timeouts de las calculadas.
const COLUMNS: [&str; 6] = [
    "TICKET ID",
    "RESUMEN",
    "DETALLE",
    "ESTADO",
    "CLIENTE",
    "CREACIÓN",
];

/// Los del dueño del token que siguen abiertos: sin los cerrados ni los cancelados.
const FILTER: &str = "[RESPONSABLE] = User() AND [ESTADO] <> 'Cerrado' AND [ESTADO] <> 'Cancelado'";

/// Filas por página (el máximo de TeamDesk) y tope de páginas, por si el filtro falla abierto.
const PAGE: usize = 500;
const MAX_PAGES: usize = 4;

/// Trae los tickets. Nunca falla: el error va dentro de la respuesta, para que la UI lo explique.
pub async fn fetch(token: &str) -> DpaFetch {
    match fetch_all(token.trim()).await {
        Ok(tickets) => DpaFetch {
            tickets,
            error: None,
        },
        Err(error) => {
            tracing::info!(?error, "no se pudieron traer los tickets de DPA");
            DpaFetch {
                tickets: Vec::new(),
                error: Some(error),
            }
        }
    }
}

async fn fetch_all(token: &str) -> Result<Vec<DpaTicket>, DpaError> {
    // Un token con espacios o caracteres de control no es de TeamDesk y no puede ir en un header.
    if token.is_empty() || !token.chars().all(|c| c.is_ascii_graphic()) {
        return Err(DpaError::Auth);
    }
    let client = client().map_err(|e| DpaError::Network(e.to_string()))?;
    let mut tickets = Vec::new();
    for page in 0..MAX_PAGES {
        let url = page_url(page * PAGE).map_err(DpaError::Api)?;
        let response = client
            .get(url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| DpaError::Network(e.to_string()))?;
        let status = response.status();
        let body = response
            .text()
            .await
            .map_err(|e| DpaError::Network(e.to_string()))?;
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(DpaError::Auth);
        }
        if !status.is_success() {
            return Err(DpaError::Api(api_message(status.as_u16(), &body)));
        }
        let rows = parse_rows(&body)?;
        let full = rows.len() == PAGE;
        tickets.extend(rows);
        if !full {
            break;
        }
    }
    Ok(tickets)
}

/// Un solo cliente HTTP para todo el daemon (reusa conexiones entre actualizaciones).
fn client() -> Result<&'static reqwest::Client, reqwest::Error> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    // rustls sin proveedor por defecto: se usa `ring`, el mismo del resto de la app. Si ya había
    // uno instalado, se deja.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .connect_timeout(Duration::from_secs(15))
        .build()?;
    Ok(CLIENT.get_or_init(|| client))
}

fn page_url(skip: usize) -> Result<reqwest::Url, String> {
    let top = PAGE.to_string();
    let skip = skip.to_string();
    let mut params: Vec<(&str, &str)> = COLUMNS.iter().map(|c| ("column", *c)).collect();
    params.push(("filter", FILTER));
    params.push(("top", &top));
    params.push(("skip", &skip));
    reqwest::Url::parse_with_params(API_URL, params).map_err(|e| e.to_string())
}

/// Las filas de `select.json` (un arreglo de objetos con una clave por columna).
fn parse_rows(body: &str) -> Result<Vec<DpaTicket>, DpaError> {
    let value: Value = serde_json::from_str(body)
        .map_err(|_| DpaError::Api("BCM respondió algo que no es JSON".into()))?;
    let Value::Array(rows) = value else {
        return Err(DpaError::Api("BCM no devolvió una lista de tickets".into()));
    };
    Ok(rows.iter().filter_map(ticket).collect())
}

fn ticket(row: &Value) -> Option<DpaTicket> {
    let row = row.as_object()?;
    let text = |key: &str| {
        row.get(key)
            .and_then(|v| match v {
                Value::String(s) => Some(s.trim().to_owned()),
                Value::Number(n) => Some(n.to_string()),
                _ => None,
            })
            .filter(|s| !s.is_empty())
    };
    let status = text("ESTADO").unwrap_or_default();
    Some(DpaTicket {
        code: text("TICKET ID").unwrap_or_default(),
        summary: text("RESUMEN").unwrap_or_default(),
        detail: text("DETALLE")
            .map(|d| plain_text(&d))
            .filter(|d| !d.is_empty()),
        status,
        client: text("CLIENTE"),
        created: text("CREACIÓN"),
    })
}

/// El detalle puede venir como HTML (texto enriquecido de TeamDesk): se pasa a texto plano, con
/// los saltos de línea de los párrafos y `<br>`. La UI nunca recibe HTML.
fn plain_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start..].find('>') else {
            out.push_str(&rest[start..]);
            rest = "";
            break;
        };
        let tag = rest[start + 1..start + end].trim().to_ascii_lowercase();
        let name = tag.trim_start_matches('/');
        if name.starts_with("br")
            || (tag.starts_with('/')
                && (name.starts_with('p') || name.starts_with("div") || name.starts_with("li")))
        {
            out.push('\n');
        }
        rest = &rest[start + end + 1..];
    }
    out.push_str(rest);
    let decoded = out
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&");
    // Sin espacios al final de cada línea ni más de una línea en blanco seguida.
    let mut lines: Vec<&str> = Vec::new();
    for line in decoded.lines().map(str::trim_end) {
        if line.is_empty() && lines.last().is_some_and(|l| l.is_empty()) {
            continue;
        }
        lines.push(line);
    }
    lines.join("\n").trim().to_owned()
}

/// El mensaje de error de TeamDesk (`{"error":…, "message":…}`) o, si no viene, el código HTTP.
fn api_message(status: u16, body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_owned))
        .map(|m| format!("{status}: {m}"))
        .unwrap_or_else(|| format!("HTTP {status}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_rows_from_select_json() {
        let body = r#"[
            {"@row.id": 812, "TICKET ID": "DPA-202612-004", "RESUMEN": " Bot de conciliación ",
             "ESTADO": "Trabajo En Proceso", "TIPO": "Mejora", "CLIENTE": null,
             "CREACIÓN": "2026-12-01T10:00:00"},
            {"TICKET ID": "DPA-202612-005", "ESTADO": ""}
        ]"#;
        let tickets = parse_rows(body).unwrap();
        assert_eq!(tickets.len(), 2);
        assert_eq!(tickets[0].code, "DPA-202612-004");
        assert_eq!(tickets[0].summary, "Bot de conciliación");
        assert_eq!(tickets[0].status, "Trabajo En Proceso");
        assert_eq!(tickets[0].client, None);
        assert_eq!(tickets[1].status, "");
    }

    #[test]
    fn detail_comes_as_plain_text() {
        assert_eq!(
            plain_text("<p>Hola &amp; chao</p><p>Línea 2<br>Línea 3</p>"),
            "Hola & chao\nLínea 2\nLínea 3"
        );
        assert_eq!(plain_text("Sin HTML\n\n\n\nFin  "), "Sin HTML\n\nFin");
        assert_eq!(plain_text("a < b"), "a < b");
    }

    #[test]
    fn rejects_what_is_not_a_list() {
        assert!(matches!(parse_rows("{}"), Err(DpaError::Api(_))));
        assert!(matches!(parse_rows("<html>"), Err(DpaError::Api(_))));
    }

    #[test]
    fn page_url_asks_only_for_the_owner_tickets() {
        let url = page_url(500).unwrap();
        let pairs: Vec<(String, String)> = url
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        assert!(pairs.contains(&("column".into(), "CREACIÓN".into())));
        assert!(pairs.contains(&("skip".into(), "500".into())));
        assert!(pairs.iter().any(|(k, v)| k == "filter"
            && v.starts_with("[RESPONSABLE] = User()")
            && v.contains("<> 'Cerrado'")
            && v.contains("<> 'Cancelado'")));
    }

    #[test]
    fn api_message_prefers_teamdesk_text() {
        assert_eq!(
            api_message(400, r#"{"error":400,"message":"Column not found"}"#),
            "400: Column not found"
        );
        assert_eq!(api_message(500, "oops"), "HTTP 500");
    }

    #[tokio::test]
    async fn bad_token_is_auth_error_without_network() {
        let result = fetch("token con espacios").await;
        assert_eq!(result.error, Some(DpaError::Auth));
        assert!(result.tickets.is_empty());
    }
}
