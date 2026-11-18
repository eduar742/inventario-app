// Lista suspensa reutilizavel (campo compacto + modal com as opcoes).
// Mesmo visual do seletor de loja da tela Criar Sessao.
//
// Selecao unica:   <ListaSuspensa rotulo="Mes" opcoes={...} valor={mes} onChange={setMes} />
// Selecao multipla: <ListaSuspensa multipla rotulo="Lojas" opcoes={...} valores={ids}
//                     onChange={setIds} textoTodos="Todas as lojas" />
//   Na multipla, lista vazia = todas (nenhum filtro).
//
// opcoes: [{ valor, rotulo, descricao?, badge? }]

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, ScrollView } from 'react-native';
import { colors, spacing, fontSize, radius } from '../theme/colors';
import Button from './Button';

export default function ListaSuspensa({
  rotulo,
  titulo,
  opcoes = [],
  valor = null,
  valores = [],
  multipla = false,
  onChange,
  textoTodos = 'Todas',
  placeholder = 'Selecione',
  estilo,
}) {
  const [aberto, setAberto] = useState(false);
  // Rascunho da selecao multipla: so vale ao tocar em Aplicar
  const [rascunho, setRascunho] = useState([]);

  function abrir() {
    setRascunho(valores);
    setAberto(true);
  }

  function textoCampo() {
    if (multipla) {
      if (valores.length === 0 || valores.length === opcoes.length) return textoTodos;
      if (valores.length === 1) {
        const op = opcoes.find(o => o.valor === valores[0]);
        return op ? op.rotulo : textoTodos;
      }
      return `${valores.length} selecionadas`;
    }
    const op = opcoes.find(o => o.valor === valor);
    return op ? op.rotulo : placeholder;
  }

  function alternar(v) {
    setRascunho(prev => (prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]));
  }

  function aplicar() {
    // Todas marcadas = sem filtro
    onChange(rascunho.length === opcoes.length ? [] : rascunho);
    setAberto(false);
  }

  const filtrado = multipla && valores.length > 0 && valores.length < opcoes.length;

  return (
    <View style={[estilos.bloco, estilo]}>
      {rotulo ? <Text style={estilos.rotulo}>{rotulo}</Text> : null}
      <TouchableOpacity style={[estilos.campo, filtrado && estilos.campoFiltrado]} onPress={abrir} activeOpacity={0.7}>
        <Text style={estilos.campoTexto} numberOfLines={1}>{textoCampo()}</Text>
        <Text style={estilos.seta}>▼</Text>
      </TouchableOpacity>

      <Modal visible={aberto} animationType="slide" transparent onRequestClose={() => setAberto(false)}>
        <View style={estilos.overlay}>
          <View style={estilos.caixa}>
            <View style={estilos.cabecalho}>
              <Text style={estilos.titulo}>{titulo || rotulo}</Text>
              <TouchableOpacity onPress={() => setAberto(false)} style={estilos.fechar}>
                <Text style={estilos.fecharTexto}>✕</Text>
              </TouchableOpacity>
            </View>

            {multipla && (
              <View style={estilos.atalhos}>
                <TouchableOpacity onPress={() => setRascunho(opcoes.map(o => o.valor))}>
                  <Text style={estilos.atalhoTexto}>Marcar todas</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setRascunho([])}>
                  <Text style={estilos.atalhoTexto}>Limpar</Text>
                </TouchableOpacity>
              </View>
            )}

            <ScrollView style={estilos.lista} bounces={false}>
              {opcoes.map(op => {
                const ativo = multipla ? rascunho.includes(op.valor) : op.valor === valor;
                return (
                  <TouchableOpacity
                    key={String(op.valor)}
                    style={[estilos.item, ativo && estilos.itemAtivo]}
                    activeOpacity={0.7}
                    onPress={() => {
                      if (multipla) { alternar(op.valor); return; }
                      onChange(op.valor);
                      setAberto(false);
                    }}
                  >
                    {multipla && (
                      <View style={[estilos.caixaMarcar, ativo && estilos.caixaMarcarAtiva]}>
                        {ativo && <Text style={estilos.caixaMarcarTexto}>✓</Text>}
                      </View>
                    )}
                    {op.badge ? (
                      <View style={[estilos.badge, ativo && estilos.badgeAtivo]}>
                        <Text style={[estilos.badgeTexto, ativo && { color: colors.white }]}>{op.badge}</Text>
                      </View>
                    ) : null}
                    <View style={{ flex: 1 }}>
                      <Text style={[estilos.itemTexto, ativo && estilos.itemTextoAtivo]} numberOfLines={1}>
                        {op.rotulo}
                      </Text>
                      {op.descricao ? <Text style={estilos.itemDescricao} numberOfLines={1}>{op.descricao}</Text> : null}
                    </View>
                    {!multipla && ativo && <Text style={estilos.check}>✓</Text>}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {multipla && (
              <View style={estilos.rodape}>
                <Button
                  titulo={rascunho.length === 0 ? `Aplicar (${textoTodos.toLowerCase()})` : `Aplicar (${rascunho.length})`}
                  onPress={aplicar}
                />
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const estilos = StyleSheet.create({
  bloco:  { minWidth: 150, flexGrow: 1, flexBasis: 150 },
  rotulo: { fontSize: fontSize.xs, fontWeight: '700', color: colors.textSecondary, marginBottom: 2 },
  campo: {
    flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.sm, paddingVertical: spacing.xs + 2,
  },
  campoFiltrado: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  campoTexto:    { flex: 1, fontSize: fontSize.sm, fontWeight: '600', color: colors.text },
  seta:          { fontSize: fontSize.xs, color: colors.primary, marginLeft: spacing.xs },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  caixa: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    maxHeight: '80%', width: '100%', maxWidth: 560, alignSelf: 'center',
    paddingBottom: spacing.md,
  },
  cabecalho: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  titulo:      { fontSize: fontSize.lg, fontWeight: '700', color: colors.text },
  fechar:      { padding: spacing.xs },
  fecharTexto: { fontSize: fontSize.lg, color: colors.textMuted },

  atalhos:     { flexDirection: 'row', gap: spacing.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  atalhoTexto: { fontSize: fontSize.sm, fontWeight: '700', color: colors.primary },

  lista: { flexGrow: 0 },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  itemAtivo:      { backgroundColor: colors.primarySoft },
  itemTexto:      { fontSize: fontSize.md, fontWeight: '600', color: colors.text },
  itemTextoAtivo: { color: colors.primary },
  itemDescricao:  { fontSize: fontSize.xs, color: colors.textSecondary, marginTop: 2 },
  check:          { fontSize: fontSize.lg, color: colors.primary },

  caixaMarcar: {
    width: 22, height: 22, borderRadius: radius.sm,
    borderWidth: 2, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  caixaMarcarAtiva: { backgroundColor: colors.primary, borderColor: colors.primary },
  caixaMarcarTexto: { color: colors.white, fontSize: fontSize.sm, fontWeight: '800' },

  badge: {
    minWidth: 40, paddingHorizontal: spacing.xs, paddingVertical: 2,
    borderRadius: radius.sm, borderWidth: 1, borderColor: colors.primary, alignItems: 'center',
  },
  badgeAtivo: { backgroundColor: colors.primary },
  badgeTexto: { fontSize: fontSize.xs, fontWeight: '700', color: colors.primary },

  rodape: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
});
