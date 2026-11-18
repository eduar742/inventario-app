// Dashboard Consolidado Gerencial
// Acesso: ADM e Gestor apenas
// Tabela com scroll horizontal mostrando todas as lojas lado a lado
// Secoes: Apuracao de Valor, Unidades e Itens — igual ao modelo Excel

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView,
  TouchableOpacity, ActivityIndicator, RefreshControl, Platform,
} from 'react-native';

import AppLayout from '../components/AppLayout';
import { colors, spacing, fontSize, radius } from '../theme/colors';
import ListaSuspensa from '../components/ListaSuspensa';
import Button from '../components/Button';
import { chamarAPI, listarNaturezas, baixarPdfConsolidado } from '../services/api';
import { avisar } from '../utils/alertas';

// ── Constantes de layout ────────────────────────────────────────────
const COL_LABEL     = 168;
const COL_CONSOL    = 130;
const COL_LOJA      = 118;
const ROW_H         = 34;
const HEADER_H      = 64;  // cabe o botao Real / Apos rejeicao
const SECTION_H     = 28;

// ── Cores ──────────────────────────────────────────────────────────
const COR_NAVY      = '#1E3A5F';
const COR_CONSOL_BG = '#FFFBEB';
const COR_CONSOL_BD = '#F59E0B';
const COR_SECAO_BG  = '#EFF6FF';
const COR_ZEBRA     = '#F8FAFC';
const COR_POS       = '#D97706';
const COR_NEG       = '#DC2626';
const COR_OK        = '#16A34A';

function _corAcur(v) {
  const n = parseFloat(v) || 0;
  if (n >= 99) return COR_OK;
  if (n >= 98) return COR_POS;
  return COR_NEG;
}

// ── Formatadores ───────────────────────────────────────────────────
function fmtM(v) {
  if (v == null || v === undefined) return '—';
  const n = parseFloat(v);
  if (isNaN(n)) return '—';
  const abs = Math.abs(n);
  const s = abs.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-R$ ' : 'R$ ') + s;
}
function fmtN(v, dec = 0) {
  if (v == null || v === undefined) return '—';
  const n = parseFloat(v);
  if (isNaN(n)) return '—';
  const abs = Math.abs(n).toFixed(dec);
  const parts = abs.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const s = parts.join(',');
  return n < 0 ? '-' + s : s;
}
function fmtP(v) {
  if (v == null) return '—';
  return parseFloat(v).toFixed(2).replace('.', ',') + '%';
}

// ── Definicao das secoes e metricas ────────────────────────────────
const SECOES = [
  {
    titulo: 'Apuração de Valor',
    metricas: [
      { label: 'Total de R$ valor',    campo: 'valor', key: 'total_estoque',   fmt: fmtM, cor: null },
      { label: 'Ajuste positivo (+)',  campo: 'valor', key: 'acerto_positivo', fmt: fmtM, cor: COR_POS },
      { label: 'Ajuste negativo (-)',  campo: 'valor', key: 'acerto_negativo', fmt: v => fmtM(-Math.abs(parseFloat(v||0))), cor: COR_NEG },
      { label: 'Diferença líquida',   campo: 'valor', key: 'ajuste_liquido',  fmt: fmtM, cor: null, destaque: true },
      { label: 'Diferença em %',      campo: 'valor', key: 'diferenca_pct',   fmt: fmtP, cor: null },
      { label: 'Acuracidade:',        campo: 'valor', key: 'acuracidade',     fmt: fmtP, cor: 'acur' },
    ],
  },
  {
    titulo: 'Apuração de Unidades',
    metricas: [
      { label: 'Total de unidades',    campo: 'unidades', key: 'total_sistema',   fmt: v => fmtN(v, 0), cor: null },
      { label: 'Ajuste positivo (+)',  campo: 'unidades', key: 'acerto_positivo', fmt: v => fmtN(v, 0), cor: COR_POS },
      { label: 'Ajuste negativo (-)',  campo: 'unidades', key: 'acerto_negativo', fmt: v => '-' + fmtN(Math.abs(parseFloat(v||0)), 0), cor: COR_NEG },
      { label: 'Diferença líquida',   campo: 'unidades', key: 'ajuste_liquido',  fmt: v => fmtN(v, 0), cor: null, destaque: true },
      { label: 'Diferença em %',      campo: 'unidades', key: 'diferenca_pct',   fmt: fmtP, cor: null },
      { label: 'Acuracidade:',        campo: 'unidades', key: 'acuracidade',     fmt: fmtP, cor: 'acur' },
    ],
  },
  {
    titulo: 'Apuração de Itens',
    metricas: [
      { label: 'Total de Itens inv.',  campo: 'itens', key: 'total',           fmt: fmtN, cor: null },
      { label: 'Ajuste positivo (+)', campo: 'itens', key: 'acerto_positivo', fmt: fmtN, cor: COR_POS },
      { label: 'Ajuste negativo (-)', campo: 'itens', key: 'acerto_negativo', fmt: v => '-' + fmtN(Math.abs(parseFloat(v||0))), cor: COR_NEG },
      { label: 'Diferença de Itens',  campo: 'itens', key: 'diferenca_itens', fmt: fmtN, cor: null, destaque: true },
      { label: 'Diferença em %',      campo: 'itens', key: 'diferenca_pct',   fmt: fmtP, cor: null },
      { label: 'Acuracidade:',        campo: 'itens', key: 'acuracidade',     fmt: fmtP, cor: 'acur' },
    ],
  },
];

// ── Consolidado montado no app ─────────────────────────────────────
// Mesmas formulas de GET /dashboard/consolidado. Usado quando alguma loja
// esta na visao "apos rejeicao" — o consolidado soma a visao de cada loja.
function _consolidarLojas(lista) {
  const s = { vt: 0, vs: 0, vf: 0, ut: 0, us: 0, uf: 0, it: 0, ip: 0, ineg: 0 };
  const num = x => parseFloat(x) || 0;
  lista.forEach(l => {
    if (!l.sessao_nome) return;
    const v = l.valor || {}, u = l.unidades || {}, i = l.itens || {};
    s.vt += num(v.total_estoque); s.vs += num(v.acerto_positivo); s.vf += num(v.acerto_negativo);
    s.ut += num(u.total_sistema); s.us += num(u.acerto_positivo); s.uf += num(u.acerto_negativo);
    s.it += num(i.total);         s.ip += num(i.acerto_positivo); s.ineg += num(i.acerto_negativo);
  });
  const r2 = x => Math.round(x * 100) / 100;
  const acur = (liq, tot) => (tot <= 0 ? 100 : r2((1 - Math.abs(liq) / tot) * 100));
  const pct = (liq, tot) => (tot <= 0 ? 0 : r2(Math.abs(liq) / tot * 100));
  const vLiq = s.vs - s.vf;
  const uLiq = s.us - s.uf;
  const iDif = s.ip + s.ineg;  // SKUs com diferenca (pos + neg)
  const iOk = Math.max(0, s.it - iDif);
  return {
    valor: {
      total_estoque: r2(s.vt), acerto_positivo: r2(s.vs), acerto_negativo: r2(s.vf),
      ajuste_liquido: r2(vLiq), diferenca_pct: pct(vLiq, s.vt), acuracidade: acur(vLiq, s.vt),
    },
    unidades: {
      total_sistema: s.ut, acerto_positivo: s.us, acerto_negativo: s.uf,
      ajuste_liquido: uLiq, diferenca_pct: pct(uLiq, s.ut), acuracidade: acur(uLiq, s.ut),
    },
    itens: {
      total: s.it, acerto_positivo: s.ip, acerto_negativo: s.ineg,
      diferenca_itens: iDif, diferenca_pct: pct(iDif, s.it), acuracidade: r2(iOk / Math.max(s.it, 1) * 100),
    },
  };
}

// ── Ultimo mes disponivel em formato YYYY-MM ───────────────────────
function _mesesRecentes(n = 12) {
  const arr = [];
  const hoje = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    arr.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return arr;
}

const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho',
  'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// "2026-11" -> "Novembro 2026"
function _rotuloMes(m) {
  const [a, mm] = m.split('-');
  return `${NOMES_MES[Number(mm) - 1]} ${a}`;
}

// Salva o PDF: web baixa direto; celular salva e abre o compartilhar
async function _salvarPdf(base64, nomeArquivo) {
  if (Platform.OS === 'web') {
    const bytes = atob(base64);
    const buf = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = nomeArquivo;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => { document.body.removeChild(link); URL.revokeObjectURL(url); }, 200);
    return;
  }
  const { default: FileSystem } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');
  const destino = FileSystem.documentDirectory + nomeArquivo;
  await FileSystem.writeAsStringAsync(destino, base64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(destino, { mimeType: 'application/pdf', dialogTitle: 'Consolidado por loja' });
  } else {
    avisar('Arquivo salvo', `Salvo: ${nomeArquivo}`);
  }
  try { await FileSystem.deleteAsync(destino, { idempotent: true }); } catch (_) {}
}

// ── Componente de celula ───────────────────────────────────────────
function Cel({ width, valor, cor, bg, bold, height = ROW_H, align = 'right', borderRight = true }) {
  return (
    <View style={[
      est.cel,
      { width, height, backgroundColor: bg || 'transparent' },
      borderRight && { borderRightWidth: 1, borderRightColor: '#E2E8F0' },
    ]}>
      <Text style={[
        est.celTxt,
        { textAlign: align, color: cor || '#0F172A', fontWeight: bold ? '700' : '400' },
      ]} numberOfLines={1}>
        {valor ?? '—'}
      </Text>
    </View>
  );
}

// ── Tela principal ─────────────────────────────────────────────────
export default function DashboardConsolidadoScreen({ navigation }) {
  const meses = _mesesRecentes();
  const [mes, setMes] = useState(meses[0]);
  const [naturezaId, setNaturezaId] = useState(null);
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // loja_id -> true quando a coluna mostra a visao "apos rejeicao do Gestor"
  const [aposRejeicao, setAposRejeicao] = useState({});
  // Lojas escolhidas na lista suspensa ([] = todas)
  const [lojasSel, setLojasSel] = useState([]);
  const [naturezas, setNaturezas] = useState([]);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  useEffect(() => {
    // Mesmo tratamento do NaturezaFiltro: prefixo "Natureza " e sem repetidos
    listarNaturezas().then(lista => {
      const ops = (lista || [])
        .map(n => ({ valor: n.id, rotulo: n.nome.startsWith('Natureza ') ? n.nome : `Natureza ${n.nome}` }))
        .filter((n, i, arr) => arr.findIndex(x => x.rotulo === n.rotulo) === i);
      setNaturezas(ops);
    }).catch(() => {});
  }, []);

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCarregando(true);
    try {
      const p = new URLSearchParams();
      if (mes) p.append('mes_referencia', mes);
      if (naturezaId) p.append('natureza_filtro_id', naturezaId);
      const d = await chamarAPI(`/api/v1/dashboard/consolidado${p.toString() ? '?' + p : ''}`);
      setDados(d);
    } catch (_) {}
    finally { setCarregando(false); setRefreshing(false); }
  }, [mes, naturezaId]);

  useEffect(() => { carregar(); }, [carregar]);
  // Outro mes/natureza = outras sessoes: volta todas as lojas para "Real"
  useEffect(() => { setAposRejeicao({}); }, [mes, naturezaId]);

  const lojas = dados?.lojas || [];
  const gruposContados = dados?.grupos_contados || [];

  // Loja na visao "apos rejeicao": troca valor/unidades/itens pelos recalculados
  function visaoDaLoja(loja) {
    if (aposRejeicao[loja.loja_id] && loja.apos_rejeicao) {
      return { ...loja, ...loja.apos_rejeicao };
    }
    return loja;
  }

  function alternarVisao(lojaId) {
    setAposRejeicao(prev => ({ ...prev, [lojaId]: !prev[lojaId] }));
  }

  // Lojas escolhidas no filtro (sem filtro = todas; sem sessao exibe zeros)
  const lojasVisiveis = lojasSel.length > 0 ? lojas.filter(l => lojasSel.includes(l.loja_id)) : lojas;
  const lojasColunas = lojasVisiveis.map(visaoDaLoja);
  const algumaAposRejeicao = lojasVisiveis.some(l => aposRejeicao[l.loja_id] && l.apos_rejeicao);
  const totalRejeitadas = lojasVisiveis.reduce((t, l) => t + (l.rejeitadas_gestor || 0), 0);
  // Sem filtro de loja e sem loja alternada, vale o consolidado da API;
  // senao soma so as colunas exibidas (mesmas formulas)
  const consol = (algumaAposRejeicao || lojasSel.length > 0) ? _consolidarLojas(lojasColunas) : dados?.consolidado;

  const opcoesMes = meses.map(m => ({ valor: m, rotulo: _rotuloMes(m) }));
  const opcoesNatureza = [{ valor: null, rotulo: 'Todas as naturezas' }, ...naturezas];
  const opcoesLojas = lojas.map(l => ({
    valor: l.loja_id,
    rotulo: l.nome,
    badge: l.codigo,
    descricao: l.sessao_nome ? undefined : 'sem inventário no período',
  }));

  async function gerarPdf() {
    setGerandoPdf(true);
    try {
      const { base64, nomeArquivo } = await baixarPdfConsolidado({
        mesReferencia: mes,
        naturezaId,
        lojaIds: lojasSel,
        aposRejeicaoIds: lojasVisiveis.filter(l => aposRejeicao[l.loja_id] && l.apos_rejeicao).map(l => l.loja_id),
      });
      await _salvarPdf(base64, nomeArquivo);
    } catch (err) {
      avisar('Erro ao gerar PDF', err?.message || 'Tente novamente');
    } finally {
      setGerandoPdf(false);
    }
  }

  // Retorna o valor do campo, ou 0 quando a loja nao fez inventario
  function getVal(obj, campo, key) {
    const section = obj?.[campo];
    if (!section) return 0;
    return section[key] ?? 0;
  }

  if (carregando) {
    return (
      <AppLayout navigation={navigation} telaAtual="DashboardConsolidado" titulo="Dashboard Consolidado" scrollavel={false}>
        <View style={est.centro}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={est.carregandoTxt}>Carregando dados...</Text>
        </View>
      </AppLayout>
    );
  }

  const totalWidth = COL_CONSOL + lojasColunas.length * COL_LOJA;

  return (
    <AppLayout navigation={navigation} telaAtual="DashboardConsolidado" titulo="Dashboard Consolidado" scrollavel={false} semPadding>
      {/* Filtros em listas suspensas + PDF */}
      <View style={est.filtrosBox}>
        <ListaSuspensa rotulo="Mês do inventário" opcoes={opcoesMes} valor={mes} onChange={setMes} />
        <ListaSuspensa rotulo="Natureza" opcoes={opcoesNatureza} valor={naturezaId} onChange={setNaturezaId} />
        <ListaSuspensa
          multipla rotulo="Lojas" titulo="Lojas no consolidado"
          opcoes={opcoesLojas} valores={lojasSel} onChange={setLojasSel} textoTodos="Todas as lojas"
        />
        <Button
          titulo="Gerar PDF" onPress={gerarPdf} carregando={gerandoPdf}
          desabilitado={lojasColunas.length === 0} fullWidth={false} estilo={est.btnPdf}
        />
      </View>

      {/* Tabela */}
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing}
          onRefresh={() => { setRefreshing(true); carregar(true); }}
          colors={[colors.primary]} tintColor={colors.primary} />}
      >
        {/* Cabeçalho da competência + grupos contados — tudo em uma linha */}
        <View style={est.headerCompetencia}>
          <Text style={est.headerEmpresaTxt}>Inventário</Text>
          {/* Mes em que o inventario foi feito (encerramento da sessao) */}
          <Text style={est.headerMesTxt}>  Mês do inventário: {mes || '—'}</Text>
          {gruposContados.length > 0 && (
            <Text style={est.headerGrupos}>
              {'  ·  '}Grupos contados nas lojas: {gruposContados.join(', ')}
            </Text>
          )}
        </View>

        <View style={{ flexDirection: 'row' }}>
          {/* ── Coluna fixa de labels ─────────────────────────── */}
          <View style={{ width: COL_LABEL }}>
            {/* Header vazio (alinha com header de lojas) */}
            <View style={[est.headerLojaBox, { width: COL_LABEL, backgroundColor: COR_NAVY, height: HEADER_H }]} />

            {SECOES.map((secao, si) => (
              <View key={si}>
                {/* Titulo da secao */}
                <View style={[est.secaoTituloBox, { width: COL_LABEL, height: SECTION_H }]}>
                  <Text style={est.secaoTituloTxt}>{secao.titulo}</Text>
                </View>
                {/* Labels de cada metrica */}
                {secao.metricas.map((m, mi) => (
                  <View key={mi} style={[
                    est.labelBox,
                    { width: COL_LABEL, height: ROW_H },
                    (si + mi) % 2 === 0 && { backgroundColor: COR_ZEBRA },
                    m.destaque && { backgroundColor: '#F0FDF4' },
                  ]}>
                    <Text style={[est.labelTxt, m.destaque && { fontWeight: '700' }]} numberOfLines={1}>
                      {m.label}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>

          {/* ── Área horizontal rolável ────────────────────────── */}
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={{ width: totalWidth }}>
              {/* ── Header com nomes das lojas ─────────────────── */}
              <View style={{ flexDirection: 'row', height: HEADER_H }}>
                {/* Consolidado */}
                <View style={[est.headerLojaBox, {
                  width: COL_CONSOL, backgroundColor: '#92400E', height: HEADER_H,
                  borderRightWidth: 2, borderRightColor: '#D97706',
                }]}>
                  <Text style={[est.headerLojaTxt, { color: '#FEF3C7' }]}>Consolidado</Text>
                  <Text style={[est.headerLojaSubTxt, { color: '#FDE68A' }]}>
                    {lojasSel.length > 0 ? `${lojasColunas.length} loja(s) escolhida(s)` : 'Todas as lojas'}
                  </Text>
                  {algumaAposRejeicao && (
                    <Text style={[est.headerLojaSubTxt, { color: '#FDE68A', fontSize: 8 }]}>
                      c/ visão após rejeição
                    </Text>
                  )}
                </View>
                {/* Todas as lojas — com ou sem sessao */}
                {lojasColunas.map((loja, li) => {
                  const temDados = !!loja.sessao_nome;
                  return (
                    <View key={loja.loja_id} style={[est.headerLojaBox, {
                      width: COL_LOJA, height: HEADER_H,
                      backgroundColor: !temDados
                        ? '#334155'  // cinza escuro para sem dados
                        : li % 2 === 0 ? COR_NAVY : '#263D5A',
                      opacity: temDados ? 1 : 0.7,
                    }]}>
                      <Text style={est.headerLojaTxt}>{loja.codigo}</Text>
                      <Text style={est.headerLojaSubTxt} numberOfLines={1}>
                        {loja.nome.split(' - ')[1] || loja.nome}
                      </Text>
                      {!temDados && (
                        <Text style={[est.headerLojaSubTxt, { color: '#94A3B8', fontSize: 8 }]}>
                          sem dados
                        </Text>
                      )}
                      {/* Coluna soma todas as sessoes concluidas do mes */}
                      {loja.qtd_sessoes > 1 && (
                        <Text style={[est.headerLojaSubTxt, { fontSize: 8 }]}>
                          {loja.qtd_sessoes} sessões
                        </Text>
                      )}
                      {/* So aparece na loja com rejeicao do Gestor */}
                      {temDados && loja.apos_rejeicao && (
                        <TouchableOpacity
                          style={[est.btnVisao, aposRejeicao[loja.loja_id] && est.btnVisaoAtivo]}
                          onPress={() => alternarVisao(loja.loja_id)}
                        >
                          <Text style={[est.btnVisaoTxt, aposRejeicao[loja.loja_id] && est.btnVisaoTxtAtivo]}
                            numberOfLines={1}>
                            {aposRejeicao[loja.loja_id] ? 'Após rejeição' : 'Real'} ⇄
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>

              {/* ── Dados por seção ────────────────────────────── */}
              {SECOES.map((secao, si) => (
                <View key={si}>
                  {/* Titulo da secao (span) */}
                  <View style={[est.secaoTituloBox, { width: totalWidth, height: SECTION_H }]}>
                    <Text style={est.secaoTituloTxt}>{secao.titulo}</Text>
                  </View>

                  {/* Linhas de dados */}
                  {secao.metricas.map((metrica, mi) => {
                    const zebra = (si + mi) % 2 === 0 ? COR_ZEBRA : '#FFFFFF';
                    const bgRow = metrica.destaque ? '#F0FDF4' : zebra;
                    return (
                      <View key={mi} style={{ flexDirection: 'row', height: ROW_H }}>
                        {/* Coluna consolidado */}
                        {(() => {
                          const v = getVal(consol, metrica.campo, metrica.key);
                          const txt = v != null ? metrica.fmt(v) : '—';
                          const cor = metrica.cor === 'acur'
                            ? _corAcur(v)
                            : metrica.cor || '#92400E';
                          return (
                            <Cel
                              width={COL_CONSOL}
                              valor={txt}
                              cor={cor}
                              bg={COR_CONSOL_BG}
                              bold={metrica.destaque}
                              height={ROW_H}
                              borderRight={false}
                            />
                          );
                        })()}
                        {/* Colunas por loja */}
                        {lojasColunas.map(loja => {
                          const temDados = !!loja.sessao_nome;
                          const v = getVal(loja, metrica.campo, metrica.key);
                          const txt = metrica.fmt(v);
                          const cor = !temDados
                            ? '#94A3B8'                          // cinza para sem dados
                            : metrica.cor === 'acur'
                              ? _corAcur(v)
                              : metrica.cor;
                          const bg = !temDados ? '#F8FAFC' : bgRow;
                          return (
                            <Cel
                              key={loja.loja_id}
                              width={COL_LOJA}
                              valor={txt}
                              cor={cor}
                              bg={bg}
                              bold={metrica.destaque && temDados}
                              height={ROW_H}
                            />
                          );
                        })}
                      </View>
                    );
                  })}
                </View>
              ))}

              {/* Legenda do botao Real / Apos rejeicao */}
              {totalRejeitadas > 0 && (
                <View style={est.semSessaoBox}>
                  <Text style={est.semSessaoTxt}>
                    {totalRejeitadas} item(ns) rejeitado(s) pelo Gestor. "Real" mostra todas as
                    diferenças; "Após rejeição" conta esses itens como OK (saldo do sistema mantido).
                    Toque no botão da loja para alternar.
                  </Text>
                </View>
              )}

              {/* Legenda: lojas cinzas = sem inventario neste periodo */}
              {lojasVisiveis.some(l => !l.sessao_nome) && (
                <View style={est.semSessaoBox}>
                  <Text style={est.semSessaoTxt}>
                    Colunas em cinza = sem inventario concluido no periodo selecionado
                  </Text>
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      </ScrollView>
    </AppLayout>
  );
}

const est = StyleSheet.create({
  container:   { flex: 1, backgroundColor: '#F1F5F9' },
  centro:      { flex: 1, alignItems: 'center', justifyContent: 'center' },
  carregandoTxt: { marginTop: spacing.md, fontSize: fontSize.md, color: colors.textSecondary },

  // Filtros: listas suspensas lado a lado (quebram linha em tela estreita)
  filtrosBox: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end',
    gap: spacing.sm,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  btnPdf: { paddingVertical: spacing.sm, paddingHorizontal: spacing.lg },

  // Header topo
  headerCompetencia: {
    backgroundColor: COR_NAVY,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  headerEmpresaTxt: { fontSize: fontSize.md, fontWeight: '800', color: '#FFFFFF' },
  headerMesTxt:     { fontSize: fontSize.sm, color: '#93C5FD' },
  headerGrupos:     { fontSize: fontSize.sm, color: '#FDE68A', fontWeight: '600' },

  // Header de loja (coluna)
  headerLojaBox: {
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 4,
    borderRightWidth: 1, borderRightColor: 'rgba(255,255,255,0.2)',
  },
  headerLojaTxt:    { color: '#FFFFFF', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  headerLojaSubTxt: { color: 'rgba(255,255,255,0.7)', fontSize: 9, textAlign: 'center', marginTop: 2 },

  // Botao Real / Apos rejeicao (cabecalho da loja)
  btnVisao: {
    marginTop: 4,
    paddingHorizontal: 6, paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1, borderColor: colors.warningSoft,
  },
  btnVisaoAtivo:    { backgroundColor: colors.warningSoft, borderColor: colors.warning },
  btnVisaoTxt:      { fontSize: 9, fontWeight: '700', color: colors.warningSoft },
  btnVisaoTxtAtivo: { color: colors.warning },

  // Titulo de secao
  secaoTituloBox: {
    backgroundColor: COR_SECAO_BG,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderTopWidth: 1, borderTopColor: '#BFDBFE',
    borderBottomWidth: 1, borderBottomColor: '#BFDBFE',
  },
  secaoTituloTxt: {
    fontSize: 11, fontWeight: '800', color: '#1E40AF',
    textTransform: 'uppercase', letterSpacing: 0.5,
  },

  // Label fixo
  labelBox: {
    justifyContent: 'center', paddingLeft: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: '#F1F5F9',
  },
  labelTxt: { fontSize: 11, color: '#334155' },

  // Celula de dado
  cel: {
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderBottomWidth: 1, borderBottomColor: '#F1F5F9',
  },
  celTxt: { fontSize: 11 },

  // Sem sessao
  semSessaoBox: {
    padding: spacing.md,
    backgroundColor: '#FEF3C7',
    borderTopWidth: 1, borderTopColor: '#FDE68A',
  },
  semSessaoTxt: { fontSize: 11, color: '#92400E' },
});
