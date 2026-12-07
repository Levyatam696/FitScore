"""Limite de tentativas por origem (em memória, sem dependências).

Usado na criação de conta de aluno: matrícula e data de nascimento são dados que colegas podem conhecer
ou adivinhar, então tentativas repetidas que não conferem são barradas por um tempo. O contador vive no
processo (reinicia com o servidor) — suficiente para uma instalação de um único processo, como a do FitScore.
"""
from __future__ import annotations

import threading
import time
from collections import deque


class LimiteTentativas:
    def __init__(self, maximo: int, janela_s: float) -> None:
        self.maximo = maximo
        self.janela_s = janela_s
        self._falhas: dict[str, deque[float]] = {}
        self._trava = threading.Lock()

    def _recentes(self, chave: str, agora: float) -> deque[float]:
        fila = self._falhas.setdefault(chave, deque())
        while fila and agora - fila[0] > self.janela_s:
            fila.popleft()
        return fila

    def segundos_bloqueado(self, chave: str) -> int:
        """0 se pode tentar; senão, quantos segundos faltam."""
        with self._trava:
            agora = time.monotonic()
            fila = self._recentes(chave, agora)
            if len(fila) < self.maximo:
                return 0
            return max(1, int(self.janela_s - (agora - fila[0])) + 1)

    def registrar_falha(self, chave: str) -> None:
        with self._trava:
            self._recentes(chave, time.monotonic()).append(time.monotonic())

    def limpar(self) -> None:
        with self._trava:
            self._falhas.clear()
