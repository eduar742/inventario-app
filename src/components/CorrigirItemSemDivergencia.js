// Modal do ADM: corrigir, depois da conclusao, um item que bateu com o sistema
// (sem divergencia). Caso Fortaleza (dez/2026): informacoes trocadas na contagem.
// A API cria uma divergencia nova ja aprovada; as contagens nao mudam.
// Tambem corrige o custo do item (so nesta sessao): ver CorrigirCustoItem.

import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ScrollView,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { colors, spacing, fontSize, radius } from '../theme/colors';
import Button from './Button';
import { listarItensSemDivergencia, corrigirItemSemDivergencia } from '../services/api';
import { avisar, confirmar } from '../utils/alertas';
import { FormCustoItem, formatarCusto } from './CorrigirCustoItem';

export default function CorrigirItemSemDivergencia({ visivel, sessaoId, onFechar, onCorrigido, onCustoCorrigido }) {
  const [busca, setBusca] = useState('');
  const [itens, setItens] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [item, setItem] = useState(null);           // item escolhido
  const [modo, setModo] = useState('quantidade');   // 'quantidade' | 'custo'
  const [quantidade, setQuantidade] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const [salvando, setSalvando] = useState(false);
  const termoRef = useRef('');

  // Abre limpo a cada vez
  useEffect(() => {
    if (!visivel) return;
    setBusca(''); setItem(null); setModo('quantidade'); setQuantidade(''); setJustificativa('');
  }, [visivel]);

  // Busca 400 ms depois de parar de digitar
  useEffect(() => {
    if (!visivel) return undefined;
    const termo = busca.trim();
    termoRef.current = termo;
    const t = setTimeout(async () => {
      setCarregando(true);
      try {
        const lista = await listarItensSemDivergencia(sessaoId, termo);
        if (termoRef.current === termo) setItens(lista || []);
      } catch (err) {
        avisar('Erro', err.message || 'Nao foi possivel carregar os itens');
      } finally {
        setCarregando(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [busca, visivel, sessaoId]);

  function escolher(i) {
    setItem(i);
    setModo('quantidade');
    setQuantidade(String(i.quantidade).replace('.', ','));
    setJustificativa('');
  }

  async function salvar() {
    const qtd = parseFloat(quantidade.replace(',', '.'));
    if (isNaN(qtd) || qtd < 0) { avisar('Quantidade invalida', 'Informe um numero maior ou igual a zero.'); return; }
    if (qtd === item.quantidade) { avisar('Sem alteracao', 'A quantidade informada e igual a atual.'); return; }
    if (justificativa.trim().length < 5) {
      avisar('Justificativa obrigatoria', 'Descreva o motivo da correcao (minimo 5 caracteres).');
      return;
    }
    const ok = await confirmar(
      'Corrigir item sem divergencia',
      `Alterar "${item.descricao || item.sku}" de ${item.quantidade} para ${qtd}?\n\n` +
      'O item passa a ter uma divergencia ja aprovada, que entra no resumo, no dashboard e nos relatorios. ' +
      'As contagens originais nao sao alteradas e o estoque NAO muda: o acerto no ERP continua manual.',
    );
    if (!ok) return;
    setSalvando(true);
    try {
      const div = await corrigirItemSemDivergencia(sessaoId, item.produto_id, qtd, justificativa.trim());
      onCorrigido(div);
    } catch (err) {
      avisar('Erro', err.message || 'Nao foi possivel corrigir o item');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal visible={visivel} transparent animationType="fade" onRequestClose={onFechar}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={estilos.overlay}>
        <View style={estilos.caixa}>
          <Text style={estilos.titulo}>Corrigir item sem divergencia</Text>
          <Text style={estilos.dica}>Itens contados que bateram com o sistema nesta sessao.</Text>

          {!item ? (
            <>
              <TextInput
                style={estilos.input}
                value={busca}
                onChangeText={setBusca}
                placeholder="Buscar SKU, código QR ou descrição"
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                autoCapitalize="none"
              />
              {carregando ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.md }} />
              ) : (
                <ScrollView style={estilos.lista} keyboardShouldPersistTaps="handled">
                  {itens.length === 0 && (
                    <Text style={estilos.vazio}>Nenhum item sem divergencia encontrado.</Text>
                  )}
                  {itens.map(i => (
                    <TouchableOpacity key={i.produto_id} style={estilos.item} onPress={() => escolher(i)}>
                      <View style={{ flex: 1 }}>
                        <Text style={estilos.itemNome} numberOfLines={1}>{i.descricao}</Text>
                        <Text style={estilos.itemSku}>{i.sku}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={estilos.itemQtd}>{i.quantidade} {i.unidade_medida}</Text>
                        <Text style={estilos.itemSku}>{formatarCusto(i.custo_unitario)}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <Button titulo="Fechar" variante="secondary" onPress={onFechar} />
            </>
          ) : (
            <>
              {/* O que corrigir: quantidade (vira divergencia aprovada) ou custo */}
              <View style={estilos.abas}>
                {[['quantidade', 'Quantidade'], ['custo', 'Custo']].map(([valor, rotulo]) => (
                  <TouchableOpacity
                    key={valor}
                    style={[estilos.aba, modo === valor && estilos.abaAtiva]}
                    onPress={() => setModo(valor)}
                  >
                    <Text style={[estilos.abaTexto, modo === valor && estilos.abaTextoAtiva]}>{rotulo}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}

          {!!item && modo === 'custo' && (
            <FormCustoItem
              sessaoId={sessaoId}
              item={item}
              onVoltar={() => setItem(null)}
              onCorrigido={(r) => (onCustoCorrigido ? onCustoCorrigido(r) : onFechar())}
            />
          )}

          {!!item && modo === 'quantidade' && (
            <>
              <Text style={estilos.itemNome}>{item.descricao}</Text>
              <Text style={estilos.itemSku}>{item.sku} · contado = sistema: {item.quantidade} {item.unidade_medida}</Text>

              <Text style={estilos.rotulo}>QUANTIDADE CORRETA</Text>
              <TextInput
                style={estilos.input}
                value={quantidade}
                onChangeText={setQuantidade}
                keyboardType="decimal-pad"
                selectTextOnFocus
              />
              <Text style={estilos.rotulo}>JUSTIFICATIVA (OBRIGATORIA)</Text>
              <TextInput
                style={[estilos.input, { minHeight: 70, textAlignVertical: 'top' }]}
                value={justificativa}
                onChangeText={setJustificativa}
                placeholder="Ex: etiquetas trocadas entre os produtos na contagem"
                placeholderTextColor={colors.textMuted}
                multiline
              />
              <View style={estilos.acoes}>
                <Button titulo="Voltar" variante="secondary" onPress={() => setItem(null)} fullWidth={false} estilo={{ flex: 1 }} />
                <Button titulo="Salvar" onPress={salvar} carregando={salvando} fullWidth={false} estilo={{ flex: 1 }} />
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: spacing.md },
  caixa: {
    backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg,
    width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '90%', gap: spacing.sm,
  },
  titulo: { fontSize: fontSize.lg, fontWeight: '700', color: colors.text },
  dica:   { fontSize: fontSize.xs, color: colors.textSecondary },
  rotulo: { fontSize: fontSize.xs, fontWeight: '700', color: colors.textSecondary, marginTop: spacing.xs },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: fontSize.md, color: colors.text,
  },
  lista: { maxHeight: 320 },
  vazio: { fontSize: fontSize.sm, color: colors.textMuted, textAlign: 'center', marginVertical: spacing.md },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  itemNome: { fontSize: fontSize.md, fontWeight: '600', color: colors.text },
  itemSku:  { fontSize: fontSize.xs, color: colors.textSecondary },
  itemQtd:  { fontSize: fontSize.sm, fontWeight: '700', color: colors.primary },
  acoes:    { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  abas:     { flexDirection: 'row', gap: spacing.xs },
  aba: {
    flex: 1, paddingVertical: spacing.sm, borderRadius: radius.md, alignItems: 'center',
    borderWidth: 1, borderColor: colors.border,
  },
  abaAtiva:      { backgroundColor: colors.primary, borderColor: colors.primary },
  abaTexto:      { fontSize: fontSize.sm, fontWeight: '600', color: colors.textSecondary },
  abaTextoAtiva: { color: colors.white },
});
