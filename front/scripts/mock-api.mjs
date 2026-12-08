// API de mock apenas para desenvolvimento/teste do front (sem backend): node scripts/mock-api.mjs
// Reproduz os contratos de /api/health, /api/sync/status, /api/statuses, /api/dashboard/metrics, /api/deliveries e /api/deliveries/{codigo}.
import http from 'node:http'

const PORT = Number(process.env.PORT || 8000)
const cities = [['Natal','RN'],['Belo Horizonte','MG'],['Piracicaba','SP'],['Santarém','PA'],['Macapá','AP'],['Salvador','BA'],['Brasília','DF'],['Campinas','SP'],['Teresina','PI'],['Dourados','MS'],['Florianópolis','SC'],['Cascavel','PR'],['Juazeiro do Norte','CE'],['São Paulo','SP'],['São Paulo','SP'],['Campinas','SP'],['Belo Horizonte','MG'],['Uberlândia','MG'],['Curitiba','PR'],['Joinville','SC'],['Porto Alegre','RS'],['Rio de Janeiro','RJ'],['Vitória','ES'],['Goiânia','GO'],['Fortaleza','CE'],['Recife','PE'],['Manaus','AM'],['Cuiabá','MT'],['Palmas','TO'],['São Luís','MA'],['Porto Velho','RO'],['Maceió','AL'],['Aracaju','SE'],['João Pessoa','PB'],['Rio Branco','AC'],['Boa Vista','RR'],['Campo Grande','MS']]
const origins = [['Guarulhos','SP'],['Goiânia','GO'],['Contagem','MG']]
const names = ['Mercado Silveira Ltda.','Casa Moreira Ltda.','Farmácia Jesus EIRELI','Loja Câmara EIRELI','Atacado Pacheco Ltda.','Drogaria Fonseca ME','Comercial Dias EIRELI','Supermercado Rezende S.A.']
const plan = { entregue: 230, em_transito: 52, coletado: 30, aguardando_coleta: 22, saiu_para_entrega: 14, atrasada: 14, devolvida: 18, cancelada: 12, com_ocorrencia: 9, em_triagem: 5 }
const flow = {
  aguardando_coleta: [], coletado: ['coleta'], em_transito: ['coleta','saida_filial'], saiu_para_entrega: ['coleta','saida_filial','saiu_entrega'],
  entregue: ['coleta','saida_filial','saiu_entrega','entrega_realizada'], atrasada: ['coleta','saida_filial'], devolvida: ['coleta','saida_filial','devolucao'],
  cancelada: ['cancelamento'], com_ocorrencia: ['coleta','saida_filial','saiu_entrega','destinatario_ausente'], em_triagem: ['coleta'],
}
const desc = { coleta: 'Coleta realizada no remetente', saida_filial: 'Objeto em transferência para a unidade de destino', saiu_entrega: 'Objeto saiu para entrega ao destinatário', entrega_realizada: 'Entrega realizada ao destinatário', devolucao: 'Objeto devolvido ao remetente', cancelamento: 'Entrega cancelada pelo embarcador', destinatario_ausente: 'Destinatário ausente no momento da entrega' }
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const pick = (a) => a[Math.floor(rnd() * a.length)]
const code = () => 'RC' + Array.from({ length: 10 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'[Math.floor(rnd() * 34)]).join('')

const deliveries = []
const now = Date.now()
Object.entries(plan).forEach(([status, n]) => {
  for (let i = 0; i < n; i++) {
    const o = pick(origins), d = pick(cities)
    // finalizadas se espalham por 30 dias; em andamento são mais recentes (dá corpo aos gráficos do dashboard)
    const span = ['entregue', 'devolvida', 'cancelada'].includes(status) ? 30 * 24 : 8 * 24
    const created = now - (3 + rnd() * span) * 3600e3
    const steps = flow[status]
    const occ = steps.map((t, k) => ({ id: 0, type: t, description: desc[t], location: t === 'entrega_realizada' || t === 'saiu_entrega' ? `${d[0]}/${d[1]}` : `Unidade ${o[0]}/${o[1]}`, occurred_at: new Date(created + (k + 1) * 50 * 60e3).toISOString() }))
    const last = occ.length ? occ[occ.length - 1].occurred_at : new Date(created).toISOString()
    const estimated = new Date(created + (3 + Math.floor(rnd() * 5)) * 86400e3).toISOString().slice(0, 10)
    deliveries.push({
      tracking_code: code(), invoice_number: String(Math.floor(10000 + rnd() * 989999)), order_number: 'PED-' + Math.floor(100000 + rnd() * 899999),
      recipient_name: pick(names), recipient_city: d[0], recipient_state: d[1], origin_city: o[0], origin_state: o[1], status,
      estimated_delivery_date: estimated, delivered_at: status === 'entregue' ? last : null, portal_updated_at: last,
      weight_kg: Number((20 + rnd() * 300).toFixed(2)), volumes: 1 + Math.floor(rnd() * 24), merchandise_value: Number((500 + rnd() * 40000).toFixed(2)), freight_value: Number((80 + rnd() * 1500).toFixed(2)),
      portal_created_at: new Date(created).toISOString(), raw_payload: rnd() > 0.3 ? { canal_venda: pick(['Marketplace', 'Site próprio', 'Representante']) } : {}, occurrences: occ,
    })
  }
})
deliveries.sort((a, b) => b.portal_updated_at.localeCompare(a.portal_updated_at))
let occId = 1
deliveries.forEach((d) => { d.occurrences.forEach((o) => (o.id = occId++)); d.occurrences.reverse() })
// código fixo para testes
deliveries[0].tracking_code = 'RC3320U9GMQD'

// A cada 20 s, avança uma entrega em trânsito para simular o coletor (testa o polling).
setInterval(() => {
  const d = deliveries.find((x) => x.status === 'em_transito')
  if (!d) return
  d.status = 'saiu_para_entrega'
  d.portal_updated_at = new Date().toISOString()
  d.occurrences.unshift({ id: occId++, type: 'saiu_entrega', description: desc.saiu_entrega, location: `${d.recipient_city}/${d.recipient_state}`, occurred_at: d.portal_updated_at })
}, 20000)

const toSummary = ({ weight_kg, volumes, merchandise_value, freight_value, portal_created_at, raw_payload, occurrences, ...s }) => s
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(body)) }
let down = false

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/__down') { down = url.searchParams.get('on') === '1'; return send(res, 200, { down }) }
  if (down) return send(res, 503, { detail: 'indisponível' })
  const p = url.pathname
  if (p === '/api/health') return send(res, 200, { status: 'ok' })
  if (p === '/api/sync/status') return send(res, 200, { initial_load_completed: true, last_watermark_at: deliveries[0].portal_updated_at, last_run_at: new Date().toISOString(), total_deliveries: deliveries.length })
  if (p === '/api/statuses') {
    const c = {}; deliveries.forEach((d) => (c[d.status] = (c[d.status] || 0) + 1))
    return send(res, 200, { total: deliveries.length, items: Object.entries(c).map(([status, count]) => ({ status, count })) })
  }
  if (p === '/api/deliveries') {
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
    const size = Math.min(100, Number(url.searchParams.get('page_size')) || 20)
    const status = url.searchParams.get('status'); const q = (url.searchParams.get('q') || '').toLowerCase()
    let list = deliveries.filter((d) => (!status || status.split(',').includes(d.status)) && (!q || [d.tracking_code, d.invoice_number, d.recipient_name].some((v) => v.toLowerCase().includes(q))))
    const total = list.length
    return send(res, 200, { items: list.slice((page - 1) * size, page * size).map(toSummary), total, page, page_size: size, total_pages: Math.ceil(total / size) })
  }
  if (p === '/api/dashboard/metrics') {
    const days = url.searchParams.get('days')
    if (days !== null && !(Number.isInteger(Number(days)) && Number(days) >= 1 && Number(days) <= 365)) return send(res, 422, { detail: "O parâmetro 'days' deve ser um número inteiro entre 1 e 365." })
    const until = new Date(); const since = days ? new Date(until.getTime() - Number(days) * 86400e3) : null
    const list = deliveries.filter((d) => !since || new Date(d.portal_updated_at) >= since)
    const c = {}; list.forEach((d) => (c[d.status] = (c[d.status] || 0) + 1))
    const sum = (k) => Number(list.reduce((a, d) => a + (d[k] || 0), 0).toFixed(2))
    const done = list.filter((d) => d.delivered_at)
    const secs = done.reduce((a, d) => a + (new Date(d.delivered_at) - new Date(d.portal_created_at)) / 1000, 0)
    return send(res, 200, {
      period: { days: days ? Number(days) : null, since: since ? since.toISOString() : null, until: until.toISOString() },
      total_deliveries: list.length,
      statuses: { items: Object.entries(c).sort((a, b) => b[1] - a[1]).map(([status, count]) => ({ status, count })), total: list.length },
      freight_value: { count: list.length, sum: sum('freight_value') },
      merchandise_value: { count: list.length, sum: sum('merchandise_value') },
      delivered_count: done.length,
      delivery_time: { sample_size: done.length, average_seconds: done.length ? Number((secs / done.length).toFixed(2)) : null, average_hours: done.length ? Number((secs / done.length / 3600).toFixed(2)) : null },
    })
  }
  const m = /^\/api\/deliveries\/(.+)$/.exec(p)
  if (m) {
    const d = deliveries.find((x) => x.tracking_code === decodeURIComponent(m[1]))
    return d ? send(res, 200, d) : send(res, 404, { detail: 'not found' })
  }
  send(res, 404, { detail: 'not found' })
}).listen(PORT, () => console.log(`mock-api em http://localhost:${PORT}`))
