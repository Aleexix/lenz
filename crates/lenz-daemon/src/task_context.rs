//! `lenz task`: lo que el agente de una terminal sabe de su tarea. Busca en los lienzos guardados
//! la tarea (o tareas) conectada al nodo de la terminal y la escribe en texto: código, título,
//! prioridad, etiquetas, columna, descripción y checks. También las notas conectadas, que son su
//! contexto. El formato del lienzo lo define la UI (`canvas/persistence.ts`); aquí se lee sin
//! fallar si falta algo.

use serde_json::Value;

/// El contexto de la sesión `session` en el lienzo `document` (`None` si no está en él).
pub fn render(document: &str, session: &str) -> Option<String> {
    let canvas: Value = serde_json::from_str(document).ok()?;
    let nodes = canvas.get("nodes")?.as_array()?;
    if !nodes.iter().any(|n| id_of(n) == Some(session)) {
        return None;
    }
    let edges = canvas.get("edges").and_then(Value::as_array);
    let linked: Vec<&str> = edges
        .into_iter()
        .flatten()
        .filter_map(|e| {
            let (s, t) = (e.get("source")?.as_str()?, e.get("target")?.as_str()?);
            (s == session).then_some(t).or((t == session).then_some(s))
        })
        .collect();
    let of_type = |kind: &str| -> Vec<&Value> {
        nodes
            .iter()
            .filter(|n| {
                n.get("type").and_then(Value::as_str) == Some(kind)
                    && id_of(n).is_some_and(|id| linked.contains(&id))
            })
            .collect()
    };
    let mut parts: Vec<String> = of_type("task").into_iter().map(task).collect();
    parts.extend(of_type("note").into_iter().filter_map(note));
    Some(if parts.is_empty() {
        "Esta terminal no tiene ninguna tarea conectada en el lienzo.".into()
    } else {
        parts.join("\n\n")
    })
}

fn id_of(node: &Value) -> Option<&str> {
    node.get("id")?.as_str()
}

fn text<'a>(data: &'a Value, key: &str) -> &'a str {
    data.get(key).and_then(Value::as_str).unwrap_or("").trim()
}

fn task(node: &Value) -> String {
    let d = node.get("data").unwrap_or(&Value::Null);
    let mut out = vec![format!("Tarea {} · {}", text(d, "code"), text(d, "title"))];
    let mut meta = Vec::new();
    meta.push(
        match text(d, "priority") {
            "high" => "prioridad alta",
            "low" => "prioridad baja",
            _ => "prioridad media",
        }
        .to_string(),
    );
    let tags: Vec<&str> = d
        .get("tags")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    if !tags.is_empty() {
        meta.push(format!("etiquetas: {}", tags.join(", ")));
    }
    if !text(d, "status").is_empty() {
        meta.push(format!("columna: {}", text(d, "status")));
    }
    if !text(d, "dpa").is_empty() {
        meta.push(format!("ticket DPA: {}", text(d, "dpa")));
    }
    out.push(meta.join(" · "));
    let description = text(d, "description");
    if !description.is_empty() {
        out.push(format!("\nDescripción:\n{description}"));
    }
    let items: Vec<String> = d
        .get("items")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|i| {
            let mark = if i.get("done").and_then(Value::as_bool) == Some(true) {
                "[x]"
            } else {
                "[ ]"
            };
            format!("{mark} {}", text(i, "text"))
        })
        .collect();
    if !items.is_empty() {
        out.push(format!("\nChecks:\n{}", items.join("\n")));
    }
    out.join("\n")
}

fn note(node: &Value) -> Option<String> {
    let body = text(node.get("data")?, "text");
    (!body.is_empty()).then(|| format!("Nota conectada:\n{body}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const CANVAS: &str = r#"{"version":1,"nodes":[
        {"id":"s1-1","type":"terminal","x":0,"y":0},
        {"id":"task-a","type":"task","x":0,"y":0,"data":{"code":"LNZ-3","title":"Probar el carrito",
          "description":"Que el total sume el envío.","priority":"high","tags":["pagos"],
          "items":[{"id":"1","text":"Abrir la tienda","done":true},{"id":"2","text":"Pagar","done":false}]}},
        {"id":"note-a","type":"note","x":0,"y":0,"data":{"text":"Usa la tarjeta de prueba 4242."}},
        {"id":"task-b","type":"task","x":0,"y":0,"data":{"code":"LNZ-4","title":"Otra"}}
      ],"edges":[
        {"id":"e1","source":"task-a","target":"s1-1"},
        {"id":"e2","source":"note-a","target":"s1-1"}
      ]}"#;

    #[test]
    fn writes_the_connected_task_and_notes() {
        let text = render(CANVAS, "s1-1").unwrap();
        assert!(
            text.starts_with("Tarea LNZ-3 · Probar el carrito\nprioridad alta · etiquetas: pagos")
        );
        assert!(text.contains("Descripción:\nQue el total sume el envío."));
        assert!(text.contains("[x] Abrir la tienda\n[ ] Pagar"));
        assert!(text.contains("Nota conectada:\nUsa la tarjeta de prueba 4242."));
        assert!(!text.contains("LNZ-4"));
    }

    #[test]
    fn says_when_there_is_no_task_or_the_terminal_is_elsewhere() {
        let lonely = r#"{"nodes":[{"id":"s1-2","type":"terminal"}],"edges":[]}"#;
        assert!(render(lonely, "s1-2")
            .unwrap()
            .contains("no tiene ninguna tarea"));
        assert_eq!(render(CANVAS, "s9-9"), None);
        assert_eq!(render("no es json", "s1-1"), None);
    }
}
