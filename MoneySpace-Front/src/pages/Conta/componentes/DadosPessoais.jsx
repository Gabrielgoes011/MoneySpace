// Dados pessoais de quem está logado: nome, e-mail e CPF. Perfil e senha ficam em outros lugares.
// O CPF fica sempre escondido; o olhinho mostra (e libera a edição) só enquanto o dono quiser.
import { useState } from 'react';
import { Button, Input, InputGroup, Label, TextField, toast } from '@heroui/react';
import { FiEye, FiEyeOff, FiSave } from 'react-icons/fi';
import { atualizarMinhaConta } from '../../../services/contaService';
import { cpfMascara } from '../../../utils/formatar';

const CPF_ESCONDIDO = '•••.•••.•••-••';

export default function DadosPessoais({ conta, onSalvo }) {
  const [nome, setNome] = useState(conta.nome ?? '');
  const [email, setEmail] = useState(conta.email ?? '');
  const [cpf, setCpf] = useState(cpfMascara(conta.cpf));
  const [mostrarCpf, setMostrarCpf] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Manda os três campos; o back valida e devolve os dados gravados
  const salvar = async (e) => {
    e.preventDefault();
    setSalvando(true);
    try {
      const atualizado = await atualizarMinhaConta({ nome, email, cpf });
      onSalvo(atualizado);
      setCpf(cpfMascara(atualizado.cpf));
      // salvou: esconde de novo
      setMostrarCpf(false);
      toast.success('Dados atualizados!');
    } catch (erro) {
      toast.danger(erro.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={salvar} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField fullWidth>
          <Label>Nome</Label>
          <Input value={nome} onChange={(e) => setNome(e.target.value)} required />
        </TextField>
        <TextField fullWidth>
          <Label>E-mail</Label>
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </TextField>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
        <TextField fullWidth>
          <Label>CPF</Label>
          <InputGroup>
            {/* escondido: mostra só bolinhas e não deixa editar (o número não fica na tela) */}
            <InputGroup.Input
              inputMode="numeric"
              autoComplete="off"
              aria-label="CPF"
              readOnly={!mostrarCpf}
              value={mostrarCpf ? cpf : CPF_ESCONDIDO}
              onChange={(e) => setCpf(cpfMascara(e.target.value))}
              required
            />
            <InputGroup.Suffix>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={() => setMostrarCpf((v) => !v)}
                aria-label={mostrarCpf ? 'Esconder CPF' : 'Mostrar CPF'}
              >
                {mostrarCpf ? <FiEyeOff size={16} /> : <FiEye size={16} />}
              </Button>
            </InputGroup.Suffix>
          </InputGroup>
        </TextField>
        <Button type="submit" className="w-full sm:w-auto sm:justify-self-end" isDisabled={salvando}>
          <FiSave size={16} /> {salvando ? 'Salvando...' : 'Salvar dados'}
        </Button>
      </div>
    </form>
  );
}
