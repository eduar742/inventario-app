// Tela de selecao de sessao de inventario.
// Mostra as sessoes em andamento da loja que o operador escolheu.

import React, { useState, useEffect, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  SafeAreaView,
  RefreshControl,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';

import { colors, spacing, fontSize, radius } from '../theme/colors';
import { listarSessoes, pegarUsuario, buscarPerfilAtual, cancelarSessao, encerrarSessao, gerarDivergencias, adicionarNotaAdm, reabrirSessao, definirEstoqueSessao, previaEncerramentoAntecipado, encerrarSessaoAntecipado } from '../services/api';
import * as DocumentPicker from 'expo-document-picker';
import Button from '../components/Button';
import { formatarDataHora } from '../utils/formatadores';
import { avisar, confirmar as confirmarAlerta } from '../utils/alertas';

// Ultimos n meses em YYYY-MM (filtro de mes das concluidas)
function mesesRecentes(n = 12) {
  const arr = [];
  const hoje = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    arr.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return arr;
}

export default function SessoesScreen({ navigation, route }) {
  const { loja } = route.params;
  // filtroInicial permite que outra tela defina a aba inicial (ex: DivergenciasScreen apos aprovar)
  const filtroInicial = route.params?.filtroInicial || 'ativas';

  const [sessoes, setSessoes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [papel, setPapel] = useState('operador');
  const [cancelando, setCancelando] = useState(null);
  const [encerrando, setEncerrando] = useState(null);
  const [filtroVisao, setFiltroVisao] = useState(filtroInicial);
  // Concluidas: mes do inventario (mes de referencia); null = todos os meses
  const [filtroMes, setFiltroMes] = useState(null);
  const [modalNota, setModalNota] = useState(null); // sessao selecionada para nota
  const [novaNotaInput, setNovaNotaInput] = useState('');
  const [salvandoNota, setSalvandoNota] = useState(false);
  const [modalReabrir, setModalReabrir] = useState(null); // sessao selecionada para reabrir
  const [motivoReabrirInput, setMotivoReabrirInput] = useState('');
  const [reabrindo, setReabrindo] = useState(false);

  useEffect(() => {
    carregarDados();
  }, [filtroVisao, filtroMes]);

  // Outra tela pode voltar para esta (popTo) pedindo uma aba especifica —
  // ex: Divergencias apos concluir abre direto em "Concluidas".
  useEffect(() => {
    if (route.params?.filtroInicial) setFiltroVisao(route.params.filtroInicial);
  }, [route.params?.filtroInicial]);

  // Recarrega SEMPRE que a tela recebe foco (ex: ao voltar do Scanner/Resumo)
  useFocusEffect(
    useCallback(() => {
      carregarDados();
    }, [filtroVisao, filtroMes])
  );

  async function carregarDados() {
    try {
      let usuario = await pegarUsuario();
      // Fallback ao servidor se o cache local nao tiver o papel definido
      if (!usuario?.papel) usuario = await buscarPerfilAtual();
      setIsAdmin(usuario?.papel === 'admin');
      setPapel(usuario?.papel || 'operador');
    } catch (_) {}

    try {
      if (filtroVisao === 'concluidas') {
        const filtros = { loja_id: loja.id, status: 'concluida' };
        if (filtroMes) filtros.mes_referencia = filtroMes;
        const dados = await listarSessoes(filtros, 1, 100);
        setSessoes(dados.items || []);
      } else {
        // ativas: em_andamento + aguardando_aprovacao
        const [andamento, aguardando] = await Promise.all([
          listarSessoes({ loja_id: loja.id, status: 'em_andamento' }, 1, 200),
          listarSessoes({ loja_id: loja.id, status: 'aguardando_aprovacao' }, 1, 200),
        ]);
        setSessoes([...(aguardando.items || []), ...(andamento.items || [])]);
      }
    } catch (err) {
      avisar('Erro', err.message || 'Nao foi possivel carregar as sessoes');
    } finally {
      setCarregando(false);
      setRefreshing(false);
    }
  }

  async function handleEncerrar(sessao) {
    const ok = await confirmarAlerta(
      'Encerrar sessao',
      `Encerrar "${sessao.nome}"?\n\nIsso gera as divergencias para revisao. Operadores nao poderao mais bipar.`,
    );
    if (!ok) return;
    setEncerrando(sessao.id);
    try {
      // forcar=true: ADM/Gestor pode encerrar mesmo com produtos nunca bipados
      // (viram divergencia "nao bipado"); produtos aguardando 2a/3a contagem
      // continuam bloqueando o encerramento — o backend nao deixa pular isso.
      await encerrarSessao(sessao.id, true);
      await gerarDivergencias(sessao.id);
      await carregarDados();
      avisar('Sessao encerrada', 'Divergencias geradas. Acesse "Divergencias" para aprovar ou rejeitar os ajustes.');
    } catch (err) {
      avisar('Nao foi possivel encerrar', err.message || 'Tente novamente.');
    } finally {
      setEncerrando(null);
    }
  }

  // ADM: encerra sem esperar a 2a/3a contagem. Cada item vale a ultima
  // contagem feita; o Lider aprova em seguida, como em qualquer sessao.
  async function handleEncerrarAntecipado(sessao) {
    setEncerrando(sessao.id);
    try {
      const p = await previaEncerramentoAntecipado(sessao.id);
      const ok = await confirmarAlerta(
        'Encerrar com a contagem atual',
        `Encerrar "${sessao.nome}" sem esperar as proximas contagens?\n\n` +
        `• ${p.aguardando_recontagem} item(ns) aguardando recontagem: vale a ultima contagem feita.\n` +
        `• ${p.nao_bipados} item(ns) nunca bipado(s): entram como nao encontrados.\n\n` +
        'As divergencias vao para a aprovacao do Lider. Operadores nao poderao mais bipar.',
      );
      if (!ok) return;
      await encerrarSessaoAntecipado(sessao.id);
      await carregarDados();
      avisar('Sessao encerrada', 'Divergencias geradas com a ultima contagem de cada item.');
    } catch (err) {
      avisar('Nao foi possivel encerrar', err.message || 'Tente novamente.');
    } finally {
      setEncerrando(null);
    }
  }

  async function onRefresh() {
    setRefreshing(true);
    await carregarDados();
  }

  // Cancelar pede o motivo e NAO apaga nada (desde 26/10/2026): a sessao sai
  // da lista, mas contagens, divergencias e historico ficam guardados
  const [modalCancelar, setModalCancelar] = useState(null);
  const [motivoCancelar, setMotivoCancelar] = useState('');

  function handleCancelar(sessao) {
    setMotivoCancelar('');
    setModalCancelar(sessao);
  }

  async function confirmarCancelamento() {
    const sessao = modalCancelar;
    if (!sessao || motivoCancelar.trim().length < 5) return;
    setCancelando(sessao.id);
    try {
      await cancelarSessao(sessao.id, motivoCancelar.trim());
      setSessoes(prev => prev.filter(s => s.id !== sessao.id));
      setModalCancelar(null);
      avisar('Sessao cancelada', 'Os dados (contagens, divergencias e historico) foram preservados.');
    } catch (err) {
      avisar('Erro', err.message || 'Nao foi possivel cancelar a sessao');
    } finally {
      setCancelando(null);
    }
  }

  async function salvarNota() {
    if (!novaNotaInput.trim() || !modalNota) return;
    setSalvandoNota(true);
    try {
      const sessaoAtualizada = await adicionarNotaAdm(modalNota.id, novaNotaInput.trim());
      setSessoes(prev => prev.map(s => s.id === sessaoAtualizada.id ? { ...s, ...sessaoAtualizada } : s));
      setModalNota(sessaoAtualizada);
      setNovaNotaInput('');
    } catch (err) {
      avisar('Erro', err.message || 'Nao foi possivel salvar a nota');
    } finally {
      setSalvandoNota(false);
    }
  }

  async function confirmarReabrir() {
    if (!modalReabrir || motivoReabrirInput.trim().length < 5) return;
    setReabrindo(true);
    try {
      await reabrirSessao(modalReabrir.id, motivoReabrirInput.trim());
      setModalReabrir(null);
      setMotivoReabrirInput('');
      await carregarDados();
      avisar(
        'Sessao reaberta',
        'A sessao voltou para "Em andamento". As contagens ja registradas continuam valendo — as divergencias anteriores foram descartadas e serao recalculadas ao encerrar novamente.',
      );
    } catch (err) {
      avisar('Nao foi possivel reabrir', err.message || 'Tente novamente.');
    } finally {
      setReabrindo(false);
    }
  }

  // ADM: define o estoque proprio da sessao a partir de uma planilha (modelo
  // do sistema ou export do ERP). Cada sessao tem a sua "foto" do estoque —
  // importacoes de outras sessoes do mesmo mes nao a afetam mais.
  const [definindoEstoque, setDefinindoEstoque] = useState(null);

  async function handleDefinirEstoque(sessao) {
    // O seletor de arquivo abre PRIMEIRO, direto no clique: na web o navegador
    // bloqueia em silencio o seletor aberto depois de um window.confirm (o
    // clique "expira"). Fortaleza: o botao nao fazia nada. A confirmacao vem
    // depois de escolher o arquivo.
    let asset = null;
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['*/*'], copyToCacheDirectory: true });
      if (res.canceled) return;
      asset = res.assets[0];
    } catch (_) {
      avisar('Erro', 'Nao foi possivel abrir o seletor de arquivo.');
      return;
    }
    const nomeArq = (asset.name || '').toLowerCase();
    if (!nomeArq.endsWith('.xlsx') && !nomeArq.endsWith('.xls') && !nomeArq.endsWith('.csv')) {
      avisar('Formato invalido', 'Use arquivos .xlsx, .xls ou .csv');
      return;
    }
    const ok = await confirmarAlerta(
      'Definir estoque da sessao',
      `Arquivo: ${asset.name}\nSessao: "${sessao.nome}"\n\n` +
      'A sessao passa a ter EXATAMENTE os itens e saldos dessa planilha (modelo do sistema ou export do ERP). As contagens ja feitas sao mantidas.' +
      (sessao.status === 'aguardando_aprovacao' ? '\n\nSe nenhuma divergencia foi aprovada ainda, elas serao recalculadas.' : '')
    );
    if (!ok) return;
    setDefinindoEstoque(sessao.id);
    try {
      const r = await definirEstoqueSessao(sessao.id, asset);
      const erros = r.linhas_erro ? `\n\n${r.linhas_erro} linha(s) com erro:\n` +
        (r.erros || []).slice(0, 5).map(e => `• Linha ${e.linha}${e.codigo ? ` (${e.codigo})` : ''}: ${e.mensagem}`).join('\n') : '';
      const recalc = r.divergencias_recalculadas != null
        ? `\nDivergencias recalculadas: ${r.divergencias_recalculadas}.` : '';
      avisar('Estoque da sessao definido', `${r.produtos} produto(s) na sessao.${recalc}${erros}`);
      carregarDados();
    } catch (err) {
      avisar('Nao foi possivel definir o estoque', err.message || 'Tente novamente.');
    } finally {
      setDefinindoEstoque(null);
    }
  }

  function selecionarSessao(sessao) {
    // Sessao ja na 2a/3a contagem: vai para "Itens pendentes", que abre o
    // Scanner na rodada certa e so com os itens daquela rodada. Abrir direto
    // na 1a contagem SOMAVA a recontagem a 1a rodada (incidente Fortaleza).
    if ((sessao.rodada_atual || 1) > 1) {
      navigation.navigate('PendentesOperador', { sessao, loja });
      return;
    }
    // rodada:1 = primeira contagem; ScannerScreen controla o avanco
    navigation.navigate('Scanner', { sessao, loja, rodada: 1, itensPendentes: [] });
  }

  
  function corDoTipo(tipo) {
    return tipo === 'geral' ? colors.infoSoft : colors.warningSoft;
  }

  function corTextoTipo(tipo) {
    return tipo === 'geral' ? colors.info : colors.warning;
  }

  function badgeStatus(status) {
    const cfg = {
      'em_andamento':        { bg: colors.infoSoft,    txt: colors.info,    label: 'Em andamento' },
      'aguardando_aprovacao': { bg: colors.warningSoft, txt: colors.warning, label: 'Aguard. aprovacao' },
      'concluida':           { bg: colors.successSoft, txt: colors.success, label: 'Concluida' },
      'cancelada':           { bg: colors.dangerSoft,  txt: colors.danger,  label: 'Cancelada' },
    };
    return cfg[status] || { bg: colors.backgroundSoft, txt: colors.textSecondary, label: status };
  }

  // Papeis somente leitura: apenas visualizam, nao executam acoes
  const isReadOnly = ['gerente', 'auditor'].includes(papel);
  const podeEscrever = !isReadOnly; // admin, gestor, operador podem agir

  function renderSessao({ item }) {
    const estaCancelando = cancelando === item.id;
    const estaEncerrando = encerrando === item.id;
    const { bg, txt, label } = badgeStatus(item.status);
    // Lider e exclusivo da 3a contagem (desempate) — nao inicia a 1a contagem
    // aqui; ele usa "Ver itens pendentes" quando houver desempate a fazer.
    const podeContar = item.status === 'em_andamento' && podeEscrever && papel !== 'lider';

    // Enquanto a sessao esta em andamento, mostra o progresso da RODADA
    // ATUAL (1a/2a/3a) em vez da soma das 3 rodadas — senao a barra passa de
    // 100% assim que a 1a termina (ou com item avulso), mesmo com
    // recontagem/desempate ainda pendente. Sessao ja concluida/aguardando
    // aprovacao mostra o total da sessao inteira mesmo (ja convergiu).
    const rodadaAtual = item.rodada_atual || 1;
    const usaProgressoRodada = item.status === 'em_andamento';
    const totalProgresso  = usaProgressoRodada ? (item.total_produtos_rodada_atual ?? 0) : (item.total_produtos_loja || 0);
    const contadosProgresso = usaProgressoRodada ? (item.total_produtos_contados_rodada_atual ?? 0) : (item.total_produtos_contados || 0);
    const percentualProgresso = usaProgressoRodada ? (item.percentual_progresso_rodada_atual ?? 0) : (item.percentual_progresso || 0);

    return (
      <TouchableOpacity
        style={estilos.card}
        onPress={() => {
          if (podeContar) { selecionarSessao(item); return; }
          // Lider nao conta na 1a/2a: o card leva direto a "Itens pendentes",
          // onde ele controla as rodadas e faz o desempate (antes mostrava
          // so um aviso de acesso restrito, que confundia).
          if (item.status === 'em_andamento' && podeEscrever && papel === 'lider') {
            navigation.navigate('PendentesOperador', { sessao: item, loja });
          }
        }}
        activeOpacity={podeContar || (item.status === 'em_andamento' && papel === 'lider') ? 0.7 : 1}
        disabled={estaCancelando || estaEncerrando}
      >
        <View style={estilos.cardTopo}>
          <Text style={estilos.nomeSessao} numberOfLines={2}>
            {item.nome}
          </Text>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            {item.status === 'concluida' && item.modificado_adm && (
              <TouchableOpacity
                style={estilos.badgeAlteracao}
                onPress={() => { setModalNota(item); setNovaNotaInput(''); }}
              >
                <Text style={estilos.badgeAlteracaoTexto}>?</Text>
              </TouchableOpacity>
            )}
            <View style={[estilos.badge, { backgroundColor: corDoTipo(item.tipo) }]}>
              <Text style={[estilos.badgeTexto, { color: corTextoTipo(item.tipo) }]}>
                {item.tipo.toUpperCase()}
              </Text>
            </View>
            <View style={[estilos.badge, { backgroundColor: bg }]}>
              <Text style={[estilos.badgeTexto, { color: txt }]}>{label.toUpperCase()}</Text>
            </View>
            {usaProgressoRodada && rodadaAtual > 1 && (
              <View style={[estilos.badge, { backgroundColor: rodadaAtual === 3 ? colors.warningSoft : colors.infoSoft }]}>
                <Text style={[estilos.badgeTexto, { color: rodadaAtual === 3 ? colors.warning : colors.info }]}>
                  {rodadaAtual}ª CONTAGEM
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={estilos.metaRow}>
          {item.mes_referencia ? (
            <View style={estilos.tagMes}>
              <Text style={estilos.tagMesTexto}>{item.mes_referencia}</Text>
            </View>
          ) : null}
          {item.natureza_filtro_nome ? (
            <View style={[estilos.tagMes, { backgroundColor: colors.primarySoft, borderRadius: radius.sm }]}>
              <Text style={[estilos.tagMesTexto, { color: colors.primary }]}>
                {item.natureza_filtro_nome}
              </Text>
            </View>
          ) : null}
          <Text style={estilos.dataIniciada}>
            Iniciada em {formatarDataHora(item.iniciada_em)}
          </Text>
        </View>

        <View style={estilos.barraProgressoContainer}>
          <View style={estilos.barraProgressoFundo}>
            <View
              style={[
                estilos.barraProgressoFill,
                { width: `${percentualProgresso}%` },
              ]}
            />
          </View>
          <Text style={estilos.progressoTexto}>
            {percentualProgresso}%
          </Text>
        </View>

        <View style={estilos.rodape}>
          <View style={estilos.stat}>
            <Text style={estilos.statValor}>{totalProgresso}</Text>
            <Text style={estilos.statLabel}>Total</Text>
          </View>
          <View style={estilos.statDivisor} />
          <View style={estilos.stat}>
            <Text style={estilos.statValor}>{contadosProgresso}</Text>
            <Text style={estilos.statLabel}>Contados</Text>
          </View>
          <View style={estilos.statDivisor} />
          <View style={estilos.stat}>
            <Text style={estilos.statValor}>
              {Math.max(totalProgresso - contadosProgresso, 0)}
            </Text>
            <Text style={estilos.statLabel}>Faltam</Text>
          </View>
        </View>

        {/* Breakdown por natureza — aparece quando a sessao abrange mais de uma */}
        {item.skus_por_natureza && item.skus_por_natureza.length > 1 && (
          <View style={estilos.naturezaRow}>
            <Text style={estilos.naturezaLabel}>Naturezas: </Text>
            {item.skus_por_natureza.map(n => (
              <View key={n.natureza_id} style={estilos.naturezaChip}>
                <Text style={estilos.naturezaChipTxt}>{n.natureza_nome} ({n.total_skus})</Text>
              </View>
            ))}
          </View>
        )}

        {/* Ver pendentes: quem pode contar (operador, lider, gestor, admin) ve a lista
            separada de itens que faltou bipar / aguardando 2a ou 3a contagem */}
        {podeEscrever && item.status === 'em_andamento' && (
          <TouchableOpacity
            style={[estilos.botaoCardAcao, { backgroundColor: colors.warningSoft, marginTop: spacing.md }]}
            onPress={() => navigation.navigate('PendentesOperador', { sessao: item, loja })}
          >
            <Text style={[estilos.botaoCardAcaoTexto, { color: colors.warning }]}>Ver itens pendentes</Text>
          </TouchableOpacity>
        )}

        {/* ADM: revisar contagens e vincular itens avulsos ja durante a contagem,
            sem esperar o encerramento */}
        {isAdmin && item.status === 'em_andamento' && (
          <TouchableOpacity
            style={[estilos.botaoCardAcao, { backgroundColor: colors.primarySoft, marginTop: spacing.xs }]}
            onPress={() => navigation.navigate('RevisaoContagens', { sessao: item, loja })}
          >
            <Text style={[estilos.botaoCardAcaoTexto, { color: colors.primary, fontWeight: '700' }]}>
              Revisar contagens / itens avulsos (ADM)
            </Text>
          </TouchableOpacity>
        )}

        {/* ADM: define o estoque proprio da sessao (planilha) */}
        {isAdmin && item.status === 'em_andamento' && (
          <TouchableOpacity
            style={[estilos.botaoCardAcao, { backgroundColor: colors.backgroundSoft, borderWidth: 1, borderColor: colors.border, marginTop: spacing.xs }]}
            onPress={() => handleDefinirEstoque(item)}
            disabled={definindoEstoque === item.id}
          >
            {definindoEstoque === item.id
              ? <ActivityIndicator size="small" color={colors.primary} />
              : <Text style={[estilos.botaoCardAcaoTexto, { color: colors.textSecondary }]}>Definir estoque da sessao (ADM)</Text>}
          </TouchableOpacity>
        )}

        {/* Acompanhar ao vivo: qualquer papel nao-operador pode ver o progresso em tempo real */}
        {papel !== 'operador' && item.status === 'em_andamento' && (
          <TouchableOpacity
            style={[estilos.botaoCardAcao, { backgroundColor: colors.successSoft, marginTop: spacing.md }]}
            onPress={() => navigation.navigate('AcompanhamentoSessao', { sessao: item, loja })}
          >
            <Text style={[estilos.botaoCardAcaoTexto, { color: colors.success }]}>Acompanhar ao vivo</Text>
          </TouchableOpacity>
        )}

        {/* Encerrar sessao: admin e gestor podem encerrar sessoes da sua loja */}
        {(isAdmin || papel === 'gestor') && item.status === 'em_andamento' && (
          <TouchableOpacity
            style={estilos.botaoCancelar}
            onPress={() => handleEncerrar(item)}
            disabled={estaEncerrando}
          >
            {estaEncerrando
              ? <ActivityIndicator size="small" color={colors.warning} />
              : <Text style={[estilos.botaoCancelarTexto, { color: colors.warning }]}>Encerrar sessao</Text>
            }
          </TouchableOpacity>
        )}

        {/* Somente ADM: encerra sem esperar a 2a/3a contagem (vale a ultima feita) */}
        {isAdmin && item.status === 'em_andamento' && (
          <TouchableOpacity
            style={estilos.botaoCancelar}
            onPress={() => handleEncerrarAntecipado(item)}
            disabled={estaEncerrando}
          >
            <Text style={[estilos.botaoCancelarTexto, { color: colors.warning }]}>
              Encerrar com a contagem atual (ADM)
            </Text>
          </TouchableOpacity>
        )}

        {/* Aguardando aprovacao — admin, gestor, gerente, auditor podem ver */}
        {papel !== 'operador' && item.status === 'aguardando_aprovacao' && (
          <View style={{ gap: 4 }}>
            {/* ADM: revisar contagens antes de enviar ao gestor */}
            {isAdmin && (
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.primarySoft }]}
                onPress={() => navigation.navigate('RevisaoContagens', { sessao: item, loja })}
              >
                <Text style={[estilos.botaoCardAcaoTexto, { color: colors.primary, fontWeight: '700' }]}>
                  Revisar contagens (ADM)
                </Text>
              </TouchableOpacity>
            )}
            {/* ADM: reabre a sessao encerrada por engano, sem perder as contagens */}
            {isAdmin && (
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.backgroundSoft, borderWidth: 1, borderColor: colors.border }]}
                onPress={() => { setModalReabrir(item); setMotivoReabrirInput(''); }}
              >
                <Text style={[estilos.botaoCardAcaoTexto, { color: colors.textSecondary }]}>
                  Reabrir sessao (ADM)
                </Text>
              </TouchableOpacity>
            )}
            {/* ADM: define o estoque proprio da sessao (planilha) */}
            {isAdmin && (
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.backgroundSoft, borderWidth: 1, borderColor: colors.border }]}
                onPress={() => handleDefinirEstoque(item)}
                disabled={definindoEstoque === item.id}
              >
                {definindoEstoque === item.id
                  ? <ActivityIndicator size="small" color={colors.primary} />
                  : <Text style={[estilos.botaoCardAcaoTexto, { color: colors.textSecondary }]}>Definir estoque da sessao (ADM)</Text>}
              </TouchableOpacity>
            )}
            <View style={estilos.acoesCard}>
              {/* Divergencias: Lider, ADM e Gestor da loja (aprovacao em 3 etapas) */}
              {(isAdmin || papel === 'gestor' || papel === 'lider') && (
                <TouchableOpacity
                  style={[estilos.botaoCardAcao, { backgroundColor: colors.warningSoft, flex: 2 }]}
                  onPress={() => navigation.navigate('Divergencias', { sessao: item, loja })}
                >
                  <Text style={[estilos.botaoCardAcaoTexto, { color: colors.warning }]}>Revisar divergencias</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.infoSoft }]}
                onPress={() => navigation.navigate('HistoricoContagens', { sessao: item, loja })}
              >
                <Text style={[estilos.botaoCardAcaoTexto, { color: colors.info }]}>Historico</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Acoes pos-inventario: divergencias, historico e exportar */}
        {papel !== 'operador' && item.status === 'concluida' && (
          <View style={{ gap: 4 }}>
            <View style={estilos.acoesCard}>
              {/* Acuracidade da sessao: lider, gestor, auditor e admin */}
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.primarySoft }]}
                onPress={() => navigation.navigate('AcuracidadeSessao', { sessao: item, loja })}
              >
                <Text style={[estilos.botaoCardAcaoTexto, { color: colors.primary }]}>Acuracidade da Sessao</Text>
              </TouchableOpacity>
              {/* Divergencias: Lider, ADM e Gestor da loja (aprovacao em 3 etapas) */}
              {(isAdmin || papel === 'gestor' || papel === 'lider') && (
                <TouchableOpacity
                  style={[estilos.botaoCardAcao, { backgroundColor: colors.warningSoft }]}
                  onPress={() => navigation.navigate('Divergencias', { sessao: item, loja })}
                >
                  <Text style={[estilos.botaoCardAcaoTexto, { color: colors.warning }]}>Divergencias</Text>
                </TouchableOpacity>
              )}
              {/* Historico exibe contagens — desde 13/10/2026 o Gestor tambem ve
                  quantidades (decisao da diretoria) */}
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.infoSoft }]}
                onPress={() => navigation.navigate('HistoricoContagens', { sessao: item, loja })}
              >
                <Text style={[estilos.botaoCardAcaoTexto, { color: colors.info }]}>Historico</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.successSoft }]}
                onPress={() => navigation.navigate('ExportarRelatorio', { sessao: item, loja })}
              >
                <Text style={[estilos.botaoCardAcaoTexto, { color: colors.success }]}>Exportar</Text>
              </TouchableOpacity>
            </View>
            {/* ADM pode registrar alteracoes pos-conclusao */}
            {isAdmin && (
              <TouchableOpacity
                style={[estilos.botaoCardAcao, { backgroundColor: colors.backgroundSoft, borderWidth: 1, borderColor: colors.border }]}
                onPress={() => { setModalNota(item); setNovaNotaInput(''); }}
              >
                <Text style={[estilos.botaoCardAcaoTexto, { color: colors.textSecondary }]}>
                  {item.modificado_adm ? 'Ver / adicionar nota (ADM)' : 'Registrar alteracao (ADM)'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* M3: ADM pode excluir QUALQUER sessao — leitura-somente nao pode */}
        {isAdmin && podeEscrever && (
          <TouchableOpacity
            style={estilos.botaoCancelar}
            onPress={() => handleCancelar(item)}
            disabled={estaCancelando}
          >
            {estaCancelando ? (
              <ActivityIndicator size="small" color={colors.danger} />
            ) : (
              <Text style={estilos.botaoCancelarTexto}>
                {item.status === 'concluida' ? 'Excluir sessao (ADM)' : 'Cancelar sessao'}
              </Text>
            )}
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  }

  function ListaVazia() {
    return (
      <View style={estilos.vazioContainer}>
        <Text style={estilos.vazioTitulo}>
          {filtroVisao === 'concluidas' ? 'Nenhuma sessao concluida' : 'Nenhuma sessao em andamento'}
        </Text>
        <Text style={estilos.vazioSubtitulo}>
          {filtroVisao === 'concluidas'
            ? (filtroMes
              ? `Nenhuma sessao concluida com inventario em ${filtroMes}.`
              : 'Ainda nao ha sessoes concluidas para esta loja.')
            : 'O gestor precisa criar e iniciar uma sessao de inventario para esta loja.'}
        </Text>
      </View>
    );
  }

  if (carregando) {
    return (
      <SafeAreaView style={estilos.containerLoading}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={estilos.textoLoading}>Carregando sessoes...</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={estilos.container}>
      <View style={estilos.cabecalho}>
        {/* Linha 1: nome da loja como titulo */}
        <Text style={estilos.cabecalhoTitulo} numberOfLines={1} ellipsizeMode="tail">
          {loja.nome}
        </Text>

        {/* Linha 2: chips compactos horizontais */}
        <View style={estilos.cabecalhoChips}>
          {/* Codigo da loja */}
          <View style={estilos.chip}>
            <Text style={estilos.chipTexto}>{loja.codigo}</Text>
          </View>

          {/* Nova Sessao (admin apenas) */}
          {isAdmin && podeEscrever && (
            <TouchableOpacity
              style={[estilos.chip, estilos.chipPrimary]}
              onPress={() => navigation.navigate('CriarSessao')}
            >
              <Text style={[estilos.chipTexto, { color: colors.primary }]}>+ Nova sessao</Text>
            </TouchableOpacity>
          )}

          {/* Filtro ativas / concluidas */}
          <TouchableOpacity
            style={[estilos.chip, filtroVisao === 'ativas' && estilos.chipAtivo]}
            onPress={() => {
              if (filtroVisao === 'ativas') { setRefreshing(true); carregarDados(); }
              else setFiltroVisao('ativas');
            }}
          >
            <Text style={[estilos.chipTexto, filtroVisao === 'ativas' && estilos.chipTextoAtivo]}>
              Ativas
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[estilos.chip, filtroVisao === 'concluidas' && estilos.chipAtivo]}
            onPress={() => {
              if (filtroVisao === 'concluidas') { setRefreshing(true); carregarDados(); }
              else setFiltroVisao('concluidas');
            }}
          >
            <Text style={[estilos.chipTexto, filtroVisao === 'concluidas' && estilos.chipTextoAtivo]}>
              Concluidas
            </Text>
          </TouchableOpacity>
        </View>

        {/* Concluidas: filtro pelo mes do inventario */}
        {filtroVisao === 'concluidas' && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={estilos.mesesScroll}
            contentContainerStyle={{ gap: spacing.xs }}
          >
            {[null, ...mesesRecentes()].map(m => (
              <TouchableOpacity
                key={m || 'todos'}
                style={[estilos.chip, filtroMes === m && estilos.chipAzul]}
                onPress={() => setFiltroMes(m)}
              >
                <Text style={[estilos.chipTexto, filtroMes === m && { color: colors.primary }]}>
                  {m || 'Todos os meses'}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>

      <FlatList
        data={sessoes}
        renderItem={renderSessao}
        keyExtractor={(item) => item.id}
        contentContainerStyle={estilos.lista}
        ListEmptyComponent={ListaVazia}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); carregarDados(); }}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      />

      {/* Modal de notas do ADM */}
      <Modal
        visible={!!modalNota}
        transparent
        animationType="slide"
        onRequestClose={() => setModalNota(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={estilos.modalOverlay}
        >
          <View style={estilos.modalBox}>
            <Text style={estilos.modalTitulo}>Notas de alteracao</Text>
            {modalNota && (
              <Text style={estilos.modalSessaoNome} numberOfLines={2}>{modalNota.nome}</Text>
            )}

            {/* Historico de notas ja registradas */}
            {modalNota?.notas_adm ? (
              <ScrollView style={estilos.notasHistoricoScroll}>
                <Text style={estilos.notasHistoricoTexto}>{modalNota.notas_adm}</Text>
              </ScrollView>
            ) : (
              <Text style={estilos.semNotas}>Nenhuma nota registrada ainda.</Text>
            )}

            {/* Campo para nova nota */}
            <Text style={estilos.modalLabel}>Nova nota:</Text>
            <TextInput
              style={estilos.modalInput}
              value={novaNotaInput}
              onChangeText={setNovaNotaInput}
              placeholder="Descreva o que foi alterado..."
              placeholderTextColor={colors.textSecondary}
              multiline
              numberOfLines={3}
              maxLength={1000}
            />

            <View style={estilos.modalAcoes}>
              <TouchableOpacity
                style={[estilos.modalBotao, { backgroundColor: colors.backgroundSoft, borderWidth: 1, borderColor: colors.border }]}
                onPress={() => setModalNota(null)}
              >
                <Text style={[estilos.modalBotaoTexto, { color: colors.textSecondary }]}>Fechar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[estilos.modalBotao, { backgroundColor: colors.primary, opacity: (!novaNotaInput.trim() || salvandoNota) ? 0.5 : 1 }]}
                onPress={salvarNota}
                disabled={!novaNotaInput.trim() || salvandoNota}
              >
                {salvandoNota
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={[estilos.modalBotaoTexto, { color: '#fff' }]}>Salvar nota</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal de cancelamento: motivo obrigatorio, dados preservados */}
      <Modal
        visible={!!modalCancelar}
        transparent
        animationType="slide"
        onRequestClose={() => setModalCancelar(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={estilos.modalOverlay}
        >
          <View style={estilos.modalBox}>
            <Text style={estilos.modalTitulo}>Cancelar sessao</Text>
            {modalCancelar && (
              <Text style={estilos.modalSessaoNome} numberOfLines={2}>{modalCancelar.nome}</Text>
            )}
            <Text style={estilos.semNotas}>
              A sessao sai da lista e dos indicadores, mas as contagens, divergencias e o historico ficam guardados. O motivo e o seu nome ficam registrados.
            </Text>
            <Text style={estilos.modalLabel}>Motivo (obrigatorio):</Text>
            <TextInput
              style={estilos.modalInput}
              value={motivoCancelar}
              onChangeText={setMotivoCancelar}
              placeholder="Ex: sessao criada com a natureza errada"
              placeholderTextColor={colors.textSecondary}
              multiline
              numberOfLines={3}
              maxLength={1000}
            />
            <View style={estilos.modalAcoes}>
              <TouchableOpacity
                style={[estilos.modalBotao, { backgroundColor: colors.backgroundSoft, borderWidth: 1, borderColor: colors.border }]}
                onPress={() => setModalCancelar(null)}
              >
                <Text style={[estilos.modalBotaoTexto, { color: colors.textSecondary }]}>Voltar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[estilos.modalBotao, { backgroundColor: colors.danger, opacity: (motivoCancelar.trim().length < 5 || cancelando) ? 0.5 : 1 }]}
                onPress={confirmarCancelamento}
                disabled={motivoCancelar.trim().length < 5 || !!cancelando}
              >
                {cancelando
                  ? <ActivityIndicator size="small" color={colors.white} />
                  : <Text style={[estilos.modalBotaoTexto, { color: colors.white }]}>Cancelar sessao</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal de reabertura de sessao — apenas ADM */}
      <Modal
        visible={!!modalReabrir}
        transparent
        animationType="slide"
        onRequestClose={() => setModalReabrir(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={estilos.modalOverlay}
        >
          <View style={estilos.modalBox}>
            <Text style={estilos.modalTitulo}>Reabrir sessao</Text>
            {modalReabrir && (
              <Text style={estilos.modalSessaoNome} numberOfLines={2}>{modalReabrir.nome}</Text>
            )}
            <Text style={estilos.semNotas}>
              A sessao volta para "Em andamento" — as contagens ja registradas continuam valendo.
              As divergencias geradas anteriormente serao descartadas e recalculadas quando a
              sessao for encerrada de novo.
            </Text>

            <Text style={estilos.modalLabel}>Motivo (obrigatorio):</Text>
            <TextInput
              style={estilos.modalInput}
              value={motivoReabrirInput}
              onChangeText={setMotivoReabrirInput}
              placeholder="Ex: sessao encerrada antes de terminar o desempate..."
              placeholderTextColor={colors.textSecondary}
              multiline
              numberOfLines={3}
              maxLength={1000}
            />

            <View style={estilos.modalAcoes}>
              <TouchableOpacity
                style={[estilos.modalBotao, { backgroundColor: colors.backgroundSoft, borderWidth: 1, borderColor: colors.border }]}
                onPress={() => setModalReabrir(null)}
              >
                <Text style={[estilos.modalBotaoTexto, { color: colors.textSecondary }]}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[estilos.modalBotao, { backgroundColor: colors.primary, opacity: (motivoReabrirInput.trim().length < 5 || reabrindo) ? 0.5 : 1 }]}
                onPress={confirmarReabrir}
                disabled={motivoReabrirInput.trim().length < 5 || reabrindo}
              >
                {reabrindo
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={[estilos.modalBotaoTexto, { color: '#fff' }]}>Reabrir sessao</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const estilos = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.backgroundSoft,
  },
  containerLoading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoLoading: {
    marginTop: spacing.md,
    fontSize: fontSize.md,
    color: colors.textSecondary,
  },
  cabecalho: {
    flexDirection: 'column',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  // Linha 1: nome da loja
  cabecalhoTitulo: {
    fontSize: fontSize.lg,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
  },
  // Linha 2: chips horizontais
  cabecalhoChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.backgroundSoft,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipAtivo: {
    backgroundColor: colors.successSoft,
    borderColor: colors.success,
  },
  chipVerde: {
    backgroundColor: colors.successSoft,
    borderColor: colors.success,
  },
  chipAzul: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chipTexto: {
    fontSize: fontSize.xs,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextoAtivo: {
    color: colors.success,
  },
  mesesScroll: {
    marginTop: spacing.sm,
  },
  lista: {
    padding: spacing.lg,
    flexGrow: 1,
  },
  card: {
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTopo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.xs,
  },
  nomeSessao: {
    flex: 1,
    fontSize: fontSize.md,
    fontWeight: '600',
    color: colors.text,
    marginRight: spacing.sm,
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  badgeTexto: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  dataIniciada: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  barraProgressoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  barraProgressoFundo: {
    flex: 1,
    height: 6,
    backgroundColor: colors.border,
    borderRadius: radius.full,
    overflow: 'hidden',
    marginRight: spacing.sm,
  },
  barraProgressoFill: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: radius.full,
  },
  progressoTexto: {
    fontSize: fontSize.xs,
    fontWeight: '600',
    color: colors.primary,
    minWidth: 40,
    textAlign: 'right',
  },
  rodape: {
    flexDirection: 'row',
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
  },
  statDivisor: {
    width: 1,
    backgroundColor: colors.border,
  },
  statValor: {
    fontSize: fontSize.lg,
    fontWeight: '700',
    color: colors.text,
  },
  statLabel: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  vazioContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  vazioTitulo: {
    fontSize: fontSize.lg,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  vazioSubtitulo: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  botaoCancelar: {
    marginTop: spacing.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.dangerSoft,
  },
  botaoCancelarTexto: {
    fontSize: fontSize.sm,
    fontWeight: '600',
    color: colors.danger,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  tagMes: {
    backgroundColor: colors.infoSoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  tagMesTexto: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.info,
  },
  chipPrimary: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  naturezaRow: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    gap: 4, marginTop: spacing.xs, paddingTop: spacing.xs,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  naturezaLabel: { fontSize: 10, color: colors.textMuted },
  naturezaChip: {
    backgroundColor: '#FEF3C7', borderRadius: radius.sm,
    paddingHorizontal: 6, paddingVertical: 2,
    borderWidth: 1, borderColor: '#FDE68A',
  },
  naturezaChipTxt: { fontSize: 10, color: '#92400E', fontWeight: '600' },
  acoesCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  botaoCardAcao: {
    flex: 1, minWidth: 110, paddingVertical: spacing.sm,
    borderRadius: radius.sm, alignItems: 'center',
  },
  botaoCardAcaoTexto: {
    fontSize: fontSize.sm, fontWeight: '700',
  },
  // Badge "?" para sessoes com notas ADM
  badgeAlteracao: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: colors.warningSoft,
    borderWidth: 1, borderColor: colors.warning,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeAlteracaoTexto: {
    fontSize: 12, fontWeight: '700', color: colors.warning,
  },
  // Modal de notas
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  modalBox: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    padding: spacing.lg, paddingBottom: spacing.xl,
    maxHeight: '80%',
  },
  modalTitulo: {
    fontSize: fontSize.lg, fontWeight: '700',
    color: colors.text, marginBottom: spacing.xs,
  },
  modalSessaoNome: {
    fontSize: fontSize.sm, color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  notasHistoricoScroll: {
    maxHeight: 140, backgroundColor: colors.backgroundSoft,
    borderRadius: radius.sm, padding: spacing.sm,
    marginBottom: spacing.md,
  },
  notasHistoricoTexto: {
    fontSize: fontSize.xs, color: colors.text, lineHeight: 18,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  semNotas: {
    fontSize: fontSize.sm, color: colors.textSecondary,
    fontStyle: 'italic', marginBottom: spacing.md,
  },
  modalLabel: {
    fontSize: fontSize.sm, fontWeight: '600',
    color: colors.text, marginBottom: spacing.xs,
  },
  modalInput: {
    borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, padding: spacing.sm,
    fontSize: fontSize.sm, color: colors.text,
    backgroundColor: colors.backgroundSoft,
    minHeight: 80, textAlignVertical: 'top',
    marginBottom: spacing.md,
  },
  modalAcoes: {
    flexDirection: 'row', gap: spacing.sm,
  },
  modalBotao: {
    flex: 1, paddingVertical: spacing.sm,
    borderRadius: radius.sm, alignItems: 'center',
  },
  modalBotaoTexto: {
    fontSize: fontSize.sm, fontWeight: '700',
  },
});