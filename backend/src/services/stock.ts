import { pool } from '../db';

function fmtPrice(price: string | null): string {
  return price !== null && price !== undefined ? `$${Number(price).toFixed(2)}` : 'precio a cotizar';
}

// Catalogo de stock que se inyecta en el contexto del bot en cada mensaje.
// Solo lectura y filtrado server-side: combos vencidos o inactivos y items
// inactivos nunca llegan al modelo.
export async function buildCatalogContext(): Promise<string> {
  const { rows: items } = await pool.query(
    `SELECT kind, name, description, price, stock_qty, discount
     FROM stock_items WHERE active = true ORDER BY kind, name LIMIT 100`
  );
  const { rows: combos } = await pool.query(
    `SELECT c.id, c.name, c.description, c.price, c.limited_time, c.expires_at
     FROM combos c
     WHERE c.active = true AND (c.limited_time = false OR c.expires_at IS NULL OR c.expires_at > now())
     ORDER BY c.name LIMIT 50`
  );

  if (items.length === 0 && combos.length === 0) return '';

  const lines: string[] = ['\n\nCATALOGO ACTUAL DE LA EMPRESA (stock en vivo):'];

  const servicios = items.filter((i) => i.kind === 'servicio');
  if (servicios.length > 0) {
    lines.push('Servicios:');
    for (const s of servicios) {
      lines.push(
        `  * ${s.name} — ${fmtPrice(s.price)}.` +
          (s.discount ? ` OFERTA: ${s.discount}.` : '') +
          (s.description ? ` ${String(s.description).slice(0, 250)}` : '')
      );
    }
  }

  const productos = items.filter((i) => i.kind === 'producto');
  if (productos.length > 0) {
    lines.push('Productos:');
    for (const p of productos) {
      const disponibilidad =
        p.stock_qty === null ? '' : p.stock_qty > 0 ? ` (disponibles: ${p.stock_qty})` : ' (AGOTADO, no ofrecer)';
      lines.push(
        `  * ${p.name} — ${fmtPrice(p.price)}${disponibilidad}.` +
          (p.discount ? ` OFERTA: ${p.discount}.` : '') +
          (p.description ? ` ${String(p.description).slice(0, 250)}` : '')
      );
    }
  }

  if (combos.length > 0) {
    const { rows: comboItems } = await pool.query(
      `SELECT ci.combo_id, ci.quantity, si.name FROM combo_items ci
       JOIN stock_items si ON si.id = ci.item_id
       WHERE ci.combo_id = ANY($1::int[])`,
      [combos.map((c) => c.id)]
    );
    lines.push('Combos:');
    for (const c of combos) {
      const contenido = comboItems
        .filter((ci) => ci.combo_id === c.id)
        .map((ci) => (ci.quantity > 1 ? `${ci.quantity}x ${ci.name}` : ci.name))
        .join(' + ');
      const vigencia =
        c.limited_time && c.expires_at
          ? ` POR TIEMPO LIMITADO hasta el ${new Date(c.expires_at).toLocaleDateString('es', {
              timeZone: process.env.TIMEZONE || 'America/Santo_Domingo',
              day: 'numeric',
              month: 'long',
            })}.`
          : '';
      lines.push(
        `  * COMBO ${c.name} — ${fmtPrice(c.price)}.${vigencia}` +
          (contenido ? ` Incluye: ${contenido}.` : '') +
          (c.description ? ` ${String(c.description).slice(0, 250)}` : '')
      );
    }
  }

  lines.push(
    'Usa este catalogo para responder precios, disponibilidad y ofertas. No inventes servicios, productos, combos ni precios que no esten aqui. No ofrezcas productos agotados ni combos que no aparezcan en esta lista.'
  );
  return lines.join('\n');
}
