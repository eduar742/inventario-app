// Formulario do ADM: corrigir o custo unitario de um item depois da conclusao
// da sessao (com ou sem divergencia). Vale so para esta sessao: o estoque da
// loja e as quantidades nao mudam. Usado no card da divergencia (dentro de um
// Modal) e no modal "Corrigir item sem divergencia".

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { colors, spacing, fontSize, radius } from '../theme/colors';
import Button from './Button';
import { corrigirCustoItem } from '../services/api';
import { avisar, confirmar } from '../utils/alertas';

export function formatarCusto(v) {
  if (v == null) return 'sem custo';
  return `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

// item: { produto_id, sku, descricao, unidade_medida, custo_unitario }
export function FormCustoItem({ sessaoId, item, onVoltar, onCorrigido }) {
  const [custo, setCusto] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setCusto(item?.custo_unitario != null ? String(item.custo_unitario).replace('.', ',') : '');
    setJustificativa('');
  }, [item]);

  async function salvar() {
    const valor = parseFloat(custo.replace(',', '.'));
    if (isNaN(valor) || valor < 0) { avisar('Custo invalido', 'Informe um valor maior ou igual a zero.'); return; }
    if (item.custo_unitario != null && valor === Number(item.custo_unitario)) {
      avisar('Sem alteracao', 'O custo informado e igual ao atual.');
      return;
    }
    if (justificativa.trim().length < 5) {
      avisar('Justificativa obrigatoria', 'Descreva o motivo da correcao (minimo 5 caracteres).');
      return;
    }
    const ok = await confirmar(
      'Corrigir custo',
      `Alterar o custo de "${item.descricao || item.sku}" de ${formatarCusto(item.custo_unitario)} ` +
      `para ${formatarCusto(valor)}/${item.unidade_medida || 'UN'}?\n\n` +
      'Vale so para esta sessao: muda o valor do estoque e o R$ da divergencia (se houver) no resumo, ' +
      'no dashboard, no consolidado e nos relatorios. Quantidades, aprovacoes e o estoque da loja nao mudam.',
    );
    if (!ok) return;
    setSalvando(true);
    try {
      const r = await corrigirCustoItem(sessaoId, item.produto_id, valor, justificativa.trim());
      onCorrigido(r);
    } catch (err) {
      avisar('Erro', err.message || 'Nao foi possivel corrigir o custo');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <Text style={estilos.itemNome}>{item.descricao}</Text>
      <Text style={estilos.itemSku}>{item.sku} · custo atual: {formatarCusto(item.custo_unitario)}</Text>

      <Text style={estilos.rotulo}>CUSTO UNITARIO CORRETO (R$ por {item.unidade_medida || 'UN'})</Text>
      <TextInput
        style={estilos.input}
        value={custo}
        onChangeText={setCusto}
        keyboardType="decimal-pad"
        placeholder="0,00"
        placeholderTextColor={colors.textMuted}
        selectTextOnFocus
      />
      <Text style={estilos.rotulo}>JUSTIFICATIVA (OBRIGATORIA)</Text>
      <TextInput
        style={[estilos.input, { minHeight: 70, textAlignVertical: 'top' }]}
        value={justificativa}
        onChangeText={setJustificativa}
        placeholder="Ex: custo medio errado na importacao do estoque"
        placeholderTextColor={colors.textMuted}
        multiline
      />
      <View style={estilos.acoes}>
        <Button titulo="Voltar" variante="secondary" onPress={onVoltar} fullWidth={false} estilo={{ flex: 1 }} />
        <Button titulo="Salvar" onPress={salvar} carregando={salvando} fullWidth={false} estilo={{ flex: 1 }} />
      </View>
    </>
  );
}

// Modal usado no card da divergencia (sessao concluida)
export default function CorrigirCustoItem({ visivel, sessaoId, item, onFechar, onCorrigido }) {
  return (
    <Modal visible={visivel && !!item} transparent animationType="fade" onRequestClose={onFechar}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={estilos.overlay}>
        <View style={estilos.caixa}>
          <Text style={estilos.titulo}>Corrigir custo (ADM)</Text>
          {!!item && (
            <FormCustoItem sessaoId={sessaoId} item={item} onVoltar={onFechar} onCorrigido={onCorrigido} />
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
  rotulo: { fontSize: fontSize.xs, fontWeight: '700', color: colors.textSecondary, marginTop: spacing.xs },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: fontSize.md, color: colors.text,
  },
  itemNome: { fontSize: fontSize.md, fontWeight: '600', color: colors.text },
  itemSku:  { fontSize: fontSize.xs, color: colors.textSecondary },
  acoes:    { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
});
