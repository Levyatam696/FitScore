import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import { Layout } from './components/Layout'
import { LayoutAluno } from './components/LayoutAluno'
import { CarregandoApp } from './components/Marca'
import { useSessao } from './contexto'
import { motorSync } from './lib/sync'
import Entrar from './pages/Entrar'
import Painel from './pages/Painel'

const Alunos = lazy(() => import('./pages/Alunos'))
const AlunoForm = lazy(() => import('./pages/AlunoForm'))
const AlunoDetalhe = lazy(() => import('./pages/AlunoDetalhe'))
const Avaliacoes = lazy(() => import('./pages/Avaliacoes'))
const NovaAvaliacao = lazy(() => import('./pages/NovaAvaliacao'))
const AvaliacaoRegistro = lazy(() => import('./pages/AvaliacaoRegistro'))
const Relatorio = lazy(() => import('./pages/Relatorio'))
const Instituicoes = lazy(() => import('./pages/Instituicoes'))
const Orientacoes = lazy(() => import('./pages/Orientacoes'))
const Referencias = lazy(() => import('./pages/Referencias'))
const Sincronizacao = lazy(() => import('./pages/Sincronizacao'))
const Perfil = lazy(() => import('./pages/Perfil'))
const AdminUsuarios = lazy(() => import('./pages/admin/Usuarios'))
const AdminAuditoria = lazy(() => import('./pages/admin/Auditoria'))
const AdminSistema = lazy(() => import('./pages/admin/Sistema'))
const NaoEncontrada = lazy(() => import('./pages/NaoEncontrada'))
const CriarConta = lazy(() => import('./pages/CriarConta'))
const CriarContaProfessor = lazy(() => import('./pages/CriarContaProfessor'))
const CriarContaProfissional = lazy(() => import('./pages/CriarContaProfissional'))
const MeusResultados = lazy(() => import('./pages/MeusResultados'))

function Protegida() {
  const { sessao, ehAluno } = useSessao()
  const local = useLocation()
  // Contas de aluno não guardam dados no aparelho nem sincronizam: leem os próprios resultados direto da API.
  useEffect(() => (sessao && !ehAluno ? motorSync.iniciar() : undefined), [sessao?.usuario.id, ehAluno]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!sessao) return <Navigate to="/entrar" replace state={{ de: local.pathname }} />
  return ehAluno ? <LayoutAluno /> : <Layout />
}

function SomenteAdmin({ children }: { children: React.ReactNode }) {
  const { ehAdmin } = useSessao()
  return ehAdmin ? <>{children}</> : <Navigate to="/" replace />
}

export default function App() {
  const { ehAluno } = useSessao()
  return (
    <Suspense fallback={<CarregandoApp />}>
      <Routes>
        <Route path="/entrar" element={<Entrar />} />
        <Route path="/criar-conta" element={<CriarConta />} />
        <Route path="/criar-conta/professor" element={<CriarContaProfessor />} />
        <Route path="/criar-conta/profissional" element={<CriarContaProfissional />} />
        {ehAluno ? (
          <Route element={<Protegida />}>
            <Route index element={<MeusResultados />} />
            <Route path="perfil" element={<Perfil />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        ) : (
        <Route element={<Protegida />}>
          <Route index element={<Painel />} />
          <Route path="alunos" element={<Alunos />} />
          <Route path="alunos/novo" element={<AlunoForm />} />
          <Route path="alunos/:id" element={<AlunoDetalhe />} />
          <Route path="alunos/:id/editar" element={<AlunoForm />} />
          <Route path="avaliacoes" element={<Avaliacoes />} />
          <Route path="avaliacoes/nova" element={<NovaAvaliacao />} />
          <Route path="avaliacoes/:id" element={<AvaliacaoRegistro />} />
          <Route path="avaliacoes/:id/relatorio" element={<Relatorio />} />
          <Route path="instituicoes" element={<Instituicoes />} />
          <Route path="orientacoes" element={<Orientacoes />} />
          <Route path="referencias" element={<Referencias />} />
          <Route path="sincronizacao" element={<Sincronizacao />} />
          <Route path="perfil" element={<Perfil />} />
          <Route path="admin/usuarios" element={<SomenteAdmin><AdminUsuarios /></SomenteAdmin>} />
          <Route path="admin/auditoria" element={<SomenteAdmin><AdminAuditoria /></SomenteAdmin>} />
          <Route path="admin/sistema" element={<SomenteAdmin><AdminSistema /></SomenteAdmin>} />
          <Route path="*" element={<NaoEncontrada />} />
        </Route>
        )}
      </Routes>
    </Suspense>
  )
}
