import { Compass } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Botao, Cartao, Vazio } from '../components/ui'

export default function NaoEncontrada() {
  const navegar = useNavigate()
  return (
    <Cartao>
      <Vazio icone={<Compass className="size-6" />} titulo="Página não encontrada" descricao="O endereço pode ter mudado ou o registro foi excluído."
        acao={<Botao onClick={() => navegar('/')}>Ir para o painel</Botao>} />
    </Cartao>
  )
}
