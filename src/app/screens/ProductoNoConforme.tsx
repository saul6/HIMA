// M84 · Producto no conforme (papeleta PRO-07). Tres pasos: el operario retiene (al ingreso o fruta ya aceptada),
// el encargado valida con su firma y el administrador decide con la suya. Las reglas las valida el servidor.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { X, Loader2, FileDown, ShieldAlert, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { BottomSheet } from '@/app/components/BottomSheet'
import { ModuloHeader } from '@/app/components/ModuloHeader'
import { Fab } from '@/app/components/Fab'
import { Boton } from '@/app/components/ui-mady/Boton'
import { ConfirmarSheet } from '@/app/components/ui-mady/ConfirmarSheet'
import { Etiqueta, type TonoEtiqueta } from '@/app/components/ui-mady/Etiqueta'
import { ListaTarjetas } from '@/app/components/ui-mady/ListaTarjetas'
import { TarjetaRegistro } from '@/app/components/ui-mady/TarjetaRegistro'
import { cn } from '@/app/components/ui/utils'
import { TituloSeccion } from '@/app/components/ui-mady/TituloSeccion'
import { EstadoVacio } from '@/app/components/ui-mady/EstadoVacio'
import { ListaSkeleton } from '@/app/components/ListaSkeleton'
import { useAuthContext } from '@/context/AuthContext'
import { codigoFormato } from '@/lib/codigoFormato'
import { fechaCorta } from '@/lib/formato'
import {
  useM84Papeletas, cargarOrigenesM84, retenerIngresoM84, retenerPosteriorM84, validarM84, dictaminarM84, mensajeErrorM84,
  hayEncargadoActivoM84, estadoPantallaM84, TEXTO_ESTADO_M84, ROL_FIRMA_M84,
  type M84Papeleta, type M84EntregaRetenida, type M84LineaAceptada, type EstadoPantallaM84,
} from '@/hooks/useM84NoConforme'
import { generarProductoNoConformePDF, generarProductoNoConformeConsolidadoPDF } from '@/lib/pdf/m84/generarProductoNoConformePDF'
import { BotonExportarConsolidado } from '@/app/components/BotonExportarConsolidado'
import { ConsolidadoRangoSheet } from '@/app/components/ConsolidadoRangoSheet'

const fieldCls = 'w-full h-10 rounded-[0.625rem] border border-border-control bg-input-background px-3 text-sm'
const areaCls = 'w-full rounded-[0.625rem] border border-border-control bg-input-background px-3 py-2 text-sm'
const TZ = 'America/Mexico_City'
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }) : '')
const diaHora = (iso: string | null) => (iso ? `${fechaCorta(new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ }))} ${hora(iso)}` : '')
// Por validar = neutro; por decidir = pendiente; liberada / rechazada = resultado con significado (menta / rojo suave).
const TONO: Record<EstadoPantallaM84, TonoEtiqueta> = { POR_VALIDAR: 'neutral', POR_DECIDIR: 'pendiente', LIBERADA: 'menta', RECHAZADA: 'error' }
const ui = (p: M84Papeleta) => { const e = estadoPantallaM84(p); return { texto: TEXTO_ESTADO_M84[e], tono: TONO[e] } }
const origenTxt = (p: M84Papeleta) => p.rechazo === 'PARCIAL' ? 'Rechazo parcial de recepción' : p.rechazo === 'TOTAL' ? 'Rechazo total de recepción'
  : p.origen === 'INGRESO' ? 'Al ingreso' : 'Posterior'

function Chip({ activo, onClick, children }: { activo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className={`h-9 px-3 rounded-[0.625rem] border text-sm font-semibold ${activo ? 'bg-primary text-primary-foreground border-primary' : 'border-border-control'}`}>
      {children}
    </button>
  )
}

export function ProductoNoConforme() {
  const { profile, codigoClave } = useAuthContext()
  const [consolidadoOpen, setConsolidadoOpen] = useState(false)
  const orgId = profile?.org_id ?? null
  const navigate = useNavigate()
  const { papeletas, firmas, loading, error, refetch } = useM84Papeletas()
  // Quién puede qué (lo valida el servidor; aquí solo se muestran u ocultan los botones).
  const esAdmin = profile?.rol === 'admin_org'
  const esEncargado = profile?.rol === 'asesor_tecnico'
  const [hayEncargado, setHayEncargado] = useState<boolean | null>(null)
  useEffect(() => {
    if (!orgId || !esAdmin) return
    let vivo = true
    hayEncargadoActivoM84(orgId).then(v => { if (vivo) setHayEncargado(v) }).catch(() => { if (vivo) setHayEncargado(null) })
    return () => { vivo = false }
  }, [orgId, esAdmin])
  // El administrador solo valida si la organización no tiene encargado activo (si no se pudo consultar, responde el servidor).
  const puedeValidar = esEncargado || (esAdmin && hayEncargado !== true)
  const codigoFmt = codigoFormato('F-FRUS-PRO-07', codigoClave)
  const abiertas = useMemo(() => papeletas.filter(p => p.estado === 'RETENIDA'), [papeletas])
  const cerradas = useMemo(() => papeletas.filter(p => p.estado !== 'RETENIDA'), [papeletas])

  const [sheet, setSheet] = useState<null | 'retener' | 'dictamen'>(null)
  const [guardando, setGuardando] = useState(false)

  function avisar(e: any) {
    const m = mensajeErrorM84(e)
    if (m.codigo === 'FIRMA_REQUERIDA') {
      toast.warning('Primero registra tu firma en tu perfil', { duration: 9000, action: { label: 'Ir a mi perfil', onClick: () => navigate('/perfil') } })
      return
    }
    // Otra persona ya la validó o ya le puso dictamen: la lista está vieja.
    if (m.codigo === 'M84_VALIDADA' || m.codigo === 'M84_CERRADA') { setSheet(null); setPorValidar(null); void refetch() }
    if (m.tipo === 'warning') toast.warning(m.texto, { duration: 7000 }); else toast.error(m.texto, { duration: 7000 })
  }

  // ── Retener
  const [tipo, setTipo] = useState<'INGRESO' | 'POSTERIOR'>('INGRESO')
  const [cargandoOrigen, setCargandoOrigen] = useState(false)
  const [retenidas, setRetenidas] = useState<M84EntregaRetenida[]>([])
  const [aceptadas, setAceptadas] = useState<M84LineaAceptada[]>([])
  const [selEntrega, setSelEntrega] = useState<string | null>(null)
  const [selLinea, setSelLinea] = useState<string | null>(null)
  const [cajas, setCajas] = useState('')
  const [motivo, setMotivo] = useState('')
  const [retiene, setRetiene] = useState('')

  async function abrirRetener() {
    if (!orgId) return
    setSelEntrega(null); setSelLinea(null); setCajas(''); setMotivo(''); setRetiene('')
    setSheet('retener'); setCargandoOrigen(true)
    try {
      const o = await cargarOrigenesM84(orgId)
      setRetenidas(o.retenidas); setAceptadas(o.aceptadas)
      setTipo(o.retenidas.length > 0 ? 'INGRESO' : 'POSTERIOR')
    } catch (e) { avisar(e) } finally { setCargandoOrigen(false) }
  }

  async function retener() {
    if (motivo.trim().length < 3) { toast.error('Escribe el motivo de la retención'); return }
    if (retiene.trim().length < 2) { toast.error('Indica quién retiene en Calidad'); return }
    setGuardando(true)
    try {
      if (tipo === 'INGRESO') {
        if (!selEntrega) { toast.error('Selecciona la entrega retenida'); setGuardando(false); return }
        const n = await retenerIngresoM84(selEntrega, motivo, retiene)
        toast.success(`${n} papeleta(s) generada(s)`)
      } else {
        const l = aceptadas.find(a => a.linea_id === selLinea)
        if (!l) { toast.error('Selecciona la fruta que se retiene'); setGuardando(false); return }
        const n = Number(cajas)
        if (!/^\d+$/.test(cajas) || n <= 0 || n > l.cajas - l.retenidas) { toast.error(`Cajas inválidas; máximo ${l.cajas - l.retenidas}`); setGuardando(false); return }
        await retenerPosteriorM84(l.linea_id, n, motivo, retiene)
        toast.success('Papeleta generada; esas cajas ya no están disponibles para prefrío')
      }
      setSheet(null)
      await refetch()
    } catch (e) { avisar(e) } finally { setGuardando(false) }
  }

  // ── Validar (encargado, con su firma)
  const [porValidar, setPorValidar] = useState<M84Papeleta | null>(null)
  const [nota, setNota] = useState('')

  async function validar() {
    if (!porValidar || guardando) return
    setGuardando(true)
    try {
      await validarM84(porValidar.id, nota)
      toast.success('Retención validada; falta que el administrador decida')
      setPorValidar(null)
      await refetch()
    } catch (e) { avisar(e) } finally { setGuardando(false) }
  }

  // ── Dictamen (administrador, con su firma)
  const [pap, setPap] = useState<M84Papeleta | null>(null)
  const [resultado, setResultado] = useState<'LIBERADA' | 'RECHAZADA' | null>(null)
  const [dictamen, setDictamen] = useState('')
  const [disposicion, setDisposicion] = useState('')

  function abrirDictamen(p: M84Papeleta) {
    // Un rechazo de recepción ya trae la disposición propuesta: se muestra escrita.
    setPap(p); setResultado(null); setDictamen(''); setDisposicion(p.rechazo ? (p.disposicion ?? '') : '')
    setSheet('dictamen')
  }

  async function dictaminar() {
    if (!pap || !resultado) { toast.error('Elige Liberar o Rechazar'); return }
    setGuardando(true)
    try {
      const r = await dictaminarM84({ papeleta: pap.id, resultado, dictamen, disposicion: resultado === 'RECHAZADA' ? disposicion : null })
      if (r.entrega === 'ACEPTADA') toast.success('Dictamen guardado; la entrega quedó aceptada')
      else if (r.entrega === 'RECHAZADA') toast.success('Dictamen guardado; la entrega quedó rechazada')
      else if (r.entrega === 'PENDIENTE_ACEPTAR') toast.info('Dictamen guardado. Falta marcar BE, L y LP y aceptar la entrega en Recepción por ítem', { duration: 8000 })
      else toast.success('Dictamen guardado')
      setSheet(null)
      await refetch()
    } catch (e) { avisar(e) } finally { setGuardando(false) }
  }

  // ── PDF
  const [pdfId, setPdfId] = useState<string | null>(null)
  async function pdfDe(p: M84Papeleta) {
    if (!orgId) return
    setPdfId(p.id)
    try { await generarProductoNoConformePDF([p], orgId, codigoClave) } catch (e: any) { toast.error(e?.message ?? 'Error al generar PDF') } finally { setPdfId(null) }
  }

  const BotonPdf = ({ p, className }: { p: M84Papeleta; className?: string }) => (
    <button onClick={() => pdfDe(p)} disabled={pdfId === p.id} aria-label="PDF de la papeleta" className={cn('p-2 rounded-lg border border-border disabled:opacity-50', className)}>
      {pdfId === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" style={{ color: 'var(--primary)' }} />}
    </button>
  )

  const Tarjeta = ({ p }: { p: M84Papeleta }) => {
    const est = estadoPantallaM84(p)
    const fs = firmas[p.id] ?? []
    const laValideYo = !!p.validada_por && p.validada_por === profile?.id
    return (
    <TarjetaRegistro
      sinFirmas
      meta={[
        ...(p.folio != null ? [<span className="hidden @min-[972px]/lista:inline">Folio {p.folio}</span>] : []),
        <span className="hidden @min-[972px]/lista:inline">{p.empresa}</span>,
        <span className="hidden @min-[972px]/lista:inline">{origenTxt(p)}</span>,
        <span className="hidden @min-[972px]/lista:inline">{fechaCorta(p.fecha)} {hora(p.retenida_en)}</span>,
      ]}
      titulo={(
        <>
          <span className="@min-[972px]/lista:hidden">#{p.codigo} · {p.embalaje} · {p.cajas} cajas</span>
          <span className="hidden @min-[972px]/lista:inline">#{p.codigo} · {p.embalaje}</span>
        </>
      )}
      tituloTexto={`#${p.codigo} · ${p.embalaje}`}
      tituloClassName="truncate @min-[972px]/lista:whitespace-normal"
      contenido={(
        <>
          <p className="text-xs text-muted-foreground truncate @min-[972px]/lista:hidden">{p.folio != null ? `Folio ${p.folio} · ` : ''}{p.empresa} · {origenTxt(p)} · {fechaCorta(p.fecha)} {hora(p.retenida_en)}</p>
          <div className="mt-1.5 hidden flex-wrap items-center gap-2 @min-[972px]/lista:flex">
            <Etiqueta tono={ui(p).tono}>{ui(p).texto}</Etiqueta>
            <Etiqueta tono="neutral">{p.cajas} cajas</Etiqueta>
          </div>
        </>
      )}
      acciones={(
        <>
          <Etiqueta tono={ui(p).tono} className="@min-[972px]/lista:hidden">{ui(p).texto}</Etiqueta>
          {BotonPdf({ p, className: "hidden @min-[972px]/lista:inline-flex" })}
        </>
      )}
    >
      <div className="mt-2 space-y-2">
        <p className="text-xs"><span className="text-muted-foreground">Motivo:</span> {p.motivo}</p>
        {p.estado === 'RETENIDA' && p.rechazo && p.disposicion && <p className="text-xs"><span className="text-muted-foreground">Disposición propuesta:</span> {p.disposicion}</p>}
        {p.validada_en && <p className="text-xs"><span className="text-muted-foreground">Validó:</span> {p.valida_nombre} · {diaHora(p.validada_en)}{p.valida_nota ? ` · ${p.valida_nota}` : ''}</p>}
        {p.dictamen && <p className="text-xs"><span className="text-muted-foreground">Dictamen:</span> {p.dictamen}{p.disposicion ? ` · Disposición: ${p.disposicion}` : ''}</p>}
        {p.estado !== 'RETENIDA' && fs.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {(['VALIDA', 'DECIDE'] as const).map(paso => {
              const f = fs.find(x => x.paso === paso)
              if (!f) return null
              return (
                <div key={paso} className="min-w-0">
                  {f.firma_png && <img src={f.firma_png} alt={`Firma de ${f.nombre_firmante}`} className="h-12 w-auto rounded border border-border bg-white" />}
                  <p className="text-xs">{f.nombre_firmante}</p>
                  <p className="text-xs text-muted-foreground">{paso === 'VALIDA' ? 'Validó' : 'Decidió'} · {ROL_FIRMA_M84[f.rol_usuario] ?? f.rol_usuario} · {diaHora(f.firmado_en)}</p>
                </div>
              )
            })}
          </div>
        )}
        {est === 'POR_DECIDIR' && esAdmin && laValideYo && <p className="text-xs text-muted-foreground">La validaste tú: decide otro administrador</p>}
        <div className="flex gap-2">
          {est === 'POR_VALIDAR' && puedeValidar && <Boton type="button" tamano="sm" className="flex-1" onClick={() => { setNota(''); setPorValidar(p) }}>Validar</Boton>}
          {est === 'POR_DECIDIR' && esAdmin && !laValideYo && <Boton type="button" tamano="sm" className="flex-1" onClick={() => abrirDictamen(p)}>Dictamen de Calidad</Boton>}
          {BotonPdf({ p, className: "@min-[972px]/lista:hidden" })}
        </div>
      </div>
    </TarjetaRegistro>
    )
  }

  return (
    <div className="flex flex-col min-h-full bg-background pb-safe-nav">
      <ModuloHeader tituloFallback="Producto No Conforme" subtitulo={`${codigoFmt} · Por evento`}
        acciones={<BotonExportarConsolidado variante="encabezado" onClick={() => setConsolidadoOpen(true)} />} />

      <div className="px-4 pt-3 min-[1224px]:hidden"><BotonExportarConsolidado onClick={() => setConsolidadoOpen(true)} /></div>
      <div className="p-4 space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl p-3" style={{ backgroundColor: 'var(--agro-danger-fill)', border: '1px solid var(--agro-red)' }}>
            <TriangleAlert className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: 'var(--agro-danger-text)' }} />
            <p className="text-xs" style={{ color: 'var(--agro-danger-text)' }}>Error al cargar las papeletas.</p>
          </div>
        )}
        <section className="space-y-2">
          <TituloSeccion>Por validar y por decidir</TituloSeccion>
          {loading ? <ListaSkeleton rejilla /> : abiertas.length === 0
            ? <EstadoVacio icono={ShieldAlert} titulo="Sin producto retenido" ayuda="Si Calidad retiene fruta, genera la papeleta con el botón +" />
            : <ListaTarjetas>{abiertas.map(p => <Fragment key={p.id}>{Tarjeta({ p })}</Fragment>)}</ListaTarjetas>}
        </section>
        {cerradas.length > 0 && (
          <section className="space-y-2">
            <TituloSeccion>Con dictamen (últimos 30 días)</TituloSeccion>
            <ListaTarjetas>{cerradas.map(p => <Fragment key={p.id}>{Tarjeta({ p })}</Fragment>)}</ListaTarjetas>
          </section>
        )}
      </div>

      <Fab onClick={abrirRetener} aria-label="Nueva retención" />

      {/* ═══ Retener ═══ */}
      <BottomSheet open={sheet === 'retener'} onClose={() => { if (!guardando) setSheet(null) }} height="85%">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-base text-foreground font-semibold">Retener producto</h2>
          <button aria-label="Cerrar" type="button" onClick={() => { if (!guardando) setSheet(null) }}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        <div className="overflow-y-auto px-4 pb-6 pt-3 space-y-5" style={{ flex: 1 }}>
          <div className="flex gap-2 flex-wrap">
            <Chip activo={tipo === 'INGRESO'} onClick={() => setTipo('INGRESO')}>Al ingreso</Chip>
            <Chip activo={tipo === 'POSTERIOR'} onClick={() => setTipo('POSTERIOR')}>Fruta ya aceptada</Chip>
          </div>
          {cargandoOrigen ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /> : tipo === 'INGRESO' ? (
            <section className="space-y-2">
              <TituloSeccion>Entrega retenida en recepción</TituloSeccion>
              {retenidas.length === 0 ? (
                <p className="text-xs text-muted-foreground">No hay entregas retenidas sin papeleta. En Recepción por ítem usa «Dictamen y conteo» → «Retener».</p>
              ) : (
                <ul className="space-y-1">
                  {retenidas.map(e => (
                    <li key={e.id}>
                      <button type="button" onClick={() => setSelEntrega(e.id)}
                        className={`w-full text-left rounded-[0.625rem] border p-2 ${selEntrega === e.id ? 'border-primary' : 'border-border'}`}>
                        <p className="text-sm font-semibold">{fechaCorta(e.fecha)} {e.hora} · Productor {e.codigo_productor}</p>
                        <p className="text-xs text-muted-foreground">{e.empresa} · {e.lineas.map(l => `#${l.codigo} (${l.cajas})`).join(', ')}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">Se genera una papeleta por ítem de la entrega.</p>
            </section>
          ) : (
            <section className="space-y-2">
              <TituloSeccion>Fruta aceptada (últimos 7 días)</TituloSeccion>
              {aceptadas.length === 0 ? <p className="text-xs text-muted-foreground">No hay fruta aceptada disponible para retener.</p> : (
                <ul className="space-y-1">
                  {aceptadas.map(l => (
                    <li key={l.linea_id}>
                      <button type="button" onClick={() => { setSelLinea(l.linea_id); setCajas(String(l.cajas - l.retenidas)) }}
                        className={`w-full text-left rounded-[0.625rem] border p-2 ${selLinea === l.linea_id ? 'border-primary' : 'border-border'}`}>
                        <p className="text-sm font-semibold">#{l.codigo} · {l.cajas - l.retenidas} cajas retenibles</p>
                        <p className="text-xs text-muted-foreground">{l.empresa} · {fechaCorta(l.fecha)} {l.hora} · Productor {l.codigo_productor}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {selLinea && (
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground font-semibold">N° de cajas retenidas *</label>
                  <input inputMode="numeric" className={fieldCls} value={cajas} onChange={e => setCajas(e.target.value.replace(/\D/g, ''))} />
                </div>
              )}
            </section>
          )}
          <section className="space-y-3">
            <TituloSeccion>Retención</TituloSeccion>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground font-semibold">Motivo de la retención *</label>
              <textarea className={areaCls} rows={3} maxLength={1000} value={motivo} onChange={e => setMotivo(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground font-semibold">Quién retiene en Calidad *</label>
              <input className={fieldCls} maxLength={120} value={retiene} onChange={e => setRetiene(e.target.value)} placeholder="Nombre de la persona de Calidad" />
            </div>
            <p className="text-xs text-muted-foreground">Hora y fecha se toman al guardar. Identifica y separa físicamente el producto. Después la valida el encargado con su firma y decide el administrador.</p>
          </section>
          <Boton type="button" onClick={retener} cargando={guardando} className="w-full">Generar papeleta</Boton>
        </div>
      </BottomSheet>

      {/* ═══ Dictamen ═══ */}
      <BottomSheet open={sheet === 'dictamen'} onClose={() => { if (!guardando) setSheet(null) }} height="85%">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-base text-foreground font-semibold">Dictamen de Calidad</h2>
          <button aria-label="Cerrar" type="button" onClick={() => { if (!guardando) setSheet(null) }}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        {pap && (
          <div className="overflow-y-auto px-4 pb-6 pt-3 space-y-5" style={{ flex: 1 }}>
            <div className="text-sm space-y-0.5">
              <p className="font-semibold">{pap.folio != null ? `Folio ${pap.folio} · ` : ''}#{pap.codigo} · {pap.embalaje} · {pap.cajas} cajas</p>
              <p className="text-xs text-muted-foreground">{pap.empresa} · {origenTxt(pap)} · retenida {fechaCorta(pap.fecha)} {hora(pap.retenida_en)} · {pap.motivo}</p>
              {pap.validada_en && <p className="text-xs text-muted-foreground">Validó: {pap.valida_nombre} · {diaHora(pap.validada_en)}</p>}
            </div>
            <div className="flex gap-2">
              <Chip activo={resultado === 'LIBERADA'} onClick={() => setResultado('LIBERADA')}>Liberar</Chip>
              <Chip activo={resultado === 'RECHAZADA'} onClick={() => setResultado('RECHAZADA')}>Rechazar</Chip>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground font-semibold">Dictamen *</label>
              <textarea className={areaCls} rows={3} maxLength={1000} value={dictamen} onChange={e => setDictamen(e.target.value)} />
            </div>
            {resultado === 'RECHAZADA' && (
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground font-semibold">Devolución o disposición que instruyó el cliente *</label>
                <textarea className={areaCls} rows={2} maxLength={500} value={disposicion} onChange={e => setDisposicion(e.target.value)} />
                {pap.rechazo && <p className="text-xs text-muted-foreground">Es la que se propuso en recepción; cámbiala si el cliente instruyó otra.</p>}
              </div>
            )}
            {resultado === 'LIBERADA' && pap.rechazo === 'PARCIAL' && (
              <div className="flex items-start gap-2 rounded-xl border border-border p-3">
                <TriangleAlert className="w-4 h-4 flex-shrink-0 mt-0.5 text-muted-foreground" />
                <p className="text-xs">Al liberar, las {pap.cajas} cajas vuelven al ítem</p>
              </div>
            )}
            <p className="text-xs text-muted-foreground">El dictamen se guarda con tu nombre y tu firma registrada.</p>
            {pap.origen === 'INGRESO' && (
              <p className="text-xs text-muted-foreground">Al dictaminar todos los ítems de la entrega, Recepción por ítem se actualiza sola: liberada entra con sus cajas; rechazada queda en 0.</p>
            )}
            <Boton type="button" onClick={dictaminar} cargando={guardando} className="w-full" disabled={!resultado}>Guardar dictamen</Boton>
          </div>
        )}
      </BottomSheet>

      {/* ═══ Validar ═══ */}
      <ConfirmarSheet
        abierto={!!porValidar}
        titulo="Validar retención"
        descripcion={porValidar ? `${porValidar.folio != null ? `Folio ${porValidar.folio} · ` : ''}#${porValidar.codigo} · ${porValidar.embalaje} · ${porValidar.cajas} cajas. Se guarda con tu firma registrada; después decide el administrador.` : undefined}
        textoConfirmar={guardando ? 'Validando…' : 'Validar con mi firma'}
        onConfirmar={validar}
        onCancelar={() => { if (!guardando) setPorValidar(null) }}
      >
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground font-semibold">Nota (opcional)</label>
          <textarea className={areaCls} rows={2} maxLength={500} value={nota} onChange={e => setNota(e.target.value)} />
        </div>
      </ConfirmarSheet>

      <ConsolidadoRangoSheet open={consolidadoOpen} onClose={() => setConsolidadoOpen(false)}
        ayuda="Todas las papeletas del periodo (por validar, por decidir, liberadas y rechazadas), una hoja por papeleta." vacio="No hay papeletas en ese periodo"
        onGenerar={(desde, hasta) => generarProductoNoConformeConsolidadoPDF(profile?.org_id ?? '', desde, hasta, codigoClave)} />
    </div>
  )
}
