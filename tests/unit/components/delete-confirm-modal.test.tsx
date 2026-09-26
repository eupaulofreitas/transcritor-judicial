import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { DeleteConfirmModal } from '@/app/components/delete-confirm-modal';

describe('DeleteConfirmModal Component', () => {
  it('1. não renderiza nada quando isOpen é false', () => {
    const html = renderToString(
      <DeleteConfirmModal
        isOpen={false}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
        sessionTitle="Audiência de Instrução - Autos 12345"
        status="completed"
      />
    );
    expect(html).toBe('');
  });

  describe('Modal de Exclusão Definitiva (sessão concluída / falha / cancelada)', () => {
    it('2. renderiza layout e textos estritos de exclusão definitiva', () => {
      const html = renderToString(
        <DeleteConfirmModal
          isOpen={true}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
          sessionTitle="Audiência de Instrução 001/2026"
          status="completed"
        />
      );

      // Acessibilidade
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('aria-labelledby="confirm-dialog-title"');
      expect(html).toContain('aria-describedby="confirm-dialog-desc"');

      // Título e badge de irreversibilidade
      expect(html).toContain('Excluir Sessão Definitivamente');
      expect(html).toContain('Ação irreversível');

      // Sessão selecionada
      expect(html).toContain('Sessão selecionada:');
      expect(html).toContain('Audiência de Instrução 001/2026');

      // Pergunta de confirmação e alerta
      expect(html).toContain('Tem certeza de que deseja excluir esta sessão de transcrição?');
      expect(html).toContain('Esta ação apagará permanentemente:');

      // Bullets de remoção
      expect(html).toContain('A transcrição;');
      expect(html).toContain('Os blocos de texto;');
      expect(html).toContain('As identificações dos falantes;');
      expect(html).toContain('O arquivo de mídia original;');
      expect(html).toContain('Demais dados associados exclusivamente à sessão.');
      expect(html).toContain('Esta ação não pode ser desfeita.');

      // Botões do rodapé
      expect(html).toContain('Cancelar');
      expect(html).toContain('Excluir Definitivamente');

      // Overlay fixed e centralizado
      expect(html).toContain('position:fixed');
      expect(html).toContain('background-color:rgba(0, 0, 0, 0.75)');
    });
  });

  describe('Modal de Cancelamento (sessão em processamento / fila / upload)', () => {
    it('3. renderiza layout e textos estritos de cancelamento seguro para sessão processing', () => {
      const html = renderToString(
        <DeleteConfirmModal
          isOpen={true}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
          sessionTitle="Depoimento Testemunha Chave"
          status="processing"
        />
      );

      // Acessibilidade
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');

      // Título e badge
      expect(html).toContain('Cancelar Processamento');
      expect(html).toContain('Interrupção segura');

      // Sessão
      expect(html).toContain('Sessão:');
      expect(html).toContain('Depoimento Testemunha Chave');

      // Explicação e bullets de cancelamento
      expect(html).toContain('O processamento desta sessão será interrompido de forma segura.');
      expect(html).toContain('Informações sobre o cancelamento:');
      expect(html).toContain('O processamento atual será cancelado;');
      expect(html).toContain('Nenhum resultado incompleto será considerado final;');
      expect(html).toContain('A sessão poderá ficar marcada como “Cancelada”;');
      expect(html).toContain('Os recursos de computação serão liberados imediatamente.');

      // Não deve ter frases de exclusão permanente
      expect(html).not.toContain('Esta ação apagará permanentemente');
      expect(html).not.toContain('Esta ação não pode ser desfeita');

      // Botões do rodapé
      expect(html).toContain('Voltar');
      expect(html).toContain('Cancelar Processamento');
    });

    it('4. renderiza cancelamento para status queued ou uploaded', () => {
      const htmlQueued = renderToString(
        <DeleteConfirmModal
          isOpen={true}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
          sessionTitle="Processo em Fila"
          status="queued"
        />
      );
      expect(htmlQueued).toContain('Cancelar Processamento');
      expect(htmlQueued).toContain('Voltar');

      const htmlUploaded = renderToString(
        <DeleteConfirmModal
          isOpen={true}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
          sessionTitle="Processo em Upload"
          status="uploaded"
        />
      );
      expect(htmlUploaded).toContain('Cancelar Processamento');
      expect(htmlUploaded).toContain('Voltar');
    });
  });

  describe('Suporte a override explícito de mode', () => {
    it('5. permite forçar mode="cancel" mesmo para status completed', () => {
      const html = renderToString(
        <DeleteConfirmModal
          isOpen={true}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
          sessionTitle="Sessão com Forçado Cancel"
          status="completed"
          mode="cancel"
        />
      );
      expect(html).toContain('Cancelar Processamento');
      expect(html).toContain('Voltar');
    });

    it('6. permite forçar mode="delete" mesmo para status processing', () => {
      const html = renderToString(
        <DeleteConfirmModal
          isOpen={true}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
          sessionTitle="Sessão com Forçado Delete"
          status="processing"
          mode="delete"
        />
      );
      expect(html).toContain('Excluir Sessão Definitivamente');
      expect(html).toContain('Excluir Definitivamente');
    });
  });
});
