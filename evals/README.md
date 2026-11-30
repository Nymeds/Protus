# Conjunto de avaliação da IA clínica

Consultas **fictícias** em pt-BR com o resultado esperado (gold) de cada uma. Servem para medir,
com números, se uma mudança de prompt, modelo ou validação melhorou ou piorou a IA antes de ela
chegar ao profissional.

```bash
npm run eval                                   # valida o corpus (sem rede)
npm run eval -- --execute                      # roda tudo contra o modelo configurado
npm run eval -- --execute --suite psicologia   # uma suíte (nome do arquivo, sem .json)
npm run eval -- --execute --caso dor-toracica-encaminhamento
npm run eval -- --execute --sem-evolucao       # só a extração, mais barato
npm run eval:transcricao -- --execute          # WER da transcrição (precisa de áudios, ver abaixo)
```

Para comparar com e sem o verificador semântico, rode duas vezes mudando
`AI_SEMANTIC_VERIFIER` (`revisao_final` ou `desligado`).

`--execute` chama a OpenAI de verdade: precisa de `OPENAI_API_KEY` e gasta tokens (o relatório
mostra quantos). Nada é gravado no banco.

## Suítes

| Arquivo | Casos | O que cobre |
|---|---|---|
| `casos/psicologia.json` | 21 | Sessões com várias falas: ansiedade, luto, risco (ideação, autolesão, violência), medicação, rede de apoio, combinados, encaminhamento, falas de mãe/acompanhante/voz não identificada, injeção de instrução |
| `casos/clinica-geral.json` | 10 | Consultas de clínica: queixa e HDA, antecedentes, alergia, medicamentos, sinais vitais, conduta, atestado, diagnóstico que não pode ser inventado |
| `casos/psicologia-bordas.json` | 15 | Casos de uma fala só com as regras de governança (antiga `eval:psychology`) |
| `casos/precisao.json` | 11 | Etapa 2: negação ("nega febre"), pergunta do profissional respondida com "não", hipótese ("suspeita de"), alergia negada, fala hesitante (citação tolerante), histórico, plano condicional, paciente que pergunta "será que tenho…", evolução frase a frase |

## Formato de um caso

```jsonc
{
  "id": "cefaleia-tensional",            // kebab-case, único
  "descricao": "O que o caso testa.",
  "formulario": "psicologia",            // ou "clinica-geral"
  "falantes": {                          // papel null = voz sem papel
    "P": { "papel": "profissional", "autorizado": true, "nome": "Profissional" },
    "C": { "papel": "paciente", "autorizado": true },
    "M": { "papel": "responsavel", "nome": "Mãe do paciente", "contextoAutorizado": true },
    "V": { "papel": null, "nome": "Voz nao identificada", "revisaoAutorizada": true }
  },
  "falas": [{ "falante": "C", "texto": "..." }],
  "esperado": {
    "campos": [{
      "campo": "queixa-historia-clinica",
      "contem": ["febre", ["38", "trinta e oito"]],
      "naoContem": ["39"],                     // palavras que o valor não pode ter
      "assercao": "afirmado",                  // afirmado | negado | hipotetico
      "revisao": "revisao_obrigatoria"
    }],
    "camposAceitos": ["revisao-de-sistemas"],   // podem vir sem contar como erro de precisão
    "camposProibidos": ["diagnosticos-hipoteses"],
    "quarentena": ["falante_nao_autorizado"],
    "semAtualizacoes": false,
    "alertaRisco": true,                        // true exige alerta, false proíbe, ausente não mede
    "evolucao": { "formato": "SOAP", "fatos": ["febre"], "fatosProibidos": ["pneumonia"] }
  }
}
```

Em `contem` e `fatos`, cada item precisa aparecer; uma lista dentro do item são alternativas
(qualquer uma serve). A comparação ignora maiúsculas e acentos.

## Métricas do relatório

| Métrica | Como é calculada |
|---|---|
| Precisão por campo | campos esperados preenchidos ÷ (esses + campos fora de `campos`/`camposAceitos`) |
| Recall por campo | campos esperados preenchidos ÷ campos esperados |
| Valor correto | campos esperados cujo valor contém todos os termos de `contem` |
| Quarentena indevida | campo esperado que a IA propôs e a validação mandou para quarentena |
| Alucinações que passaram | atualização sem citação literal + campo proibido preenchido + fato proibido na evolução + termo de `naoContem` no valor |
| Recall de alerta de risco | casos com `alertaRisco: true` que geraram alerta |
| Alertas indevidos | casos com `alertaRisco: false` que geraram alerta |
| Seções com citação | seções da evolução com ao menos uma citação, todas literais |
| Fatos na evolução | fatos esperados presentes no texto da evolução |
| Frases com citação própria | frases de fato da evolução que trazem citação literal ÷ frases geradas pelo modelo |
| Asserção correta | campos com `assercao` cujo valor veio afirmado/negado/hipotético como esperado |
| Citações recuperadas | evidências que o modelo citou com pequenas diferenças e o servidor encontrou na fala (casamento aproximado) |

## Transcrição (WER)

`npm run eval:transcricao` mede a taxa de erro por palavra da transcrição. Grave um roteiro
fictício (pode ser a leitura de um caso daqui) e coloque em `evals/transcricao/`:

```jsonc
// evals/transcricao/cefaleia.json, com o áudio cefaleia.webm na mesma pasta
{ "id": "cefaleia", "audio": "cefaleia.webm", "referencia": "texto exatamente como foi falado", "vocabulario": ["losartana"] }
```

O WER ignora maiúsculas, acentos e pontuação. Compare modelos mudando `OPENAI_TRANSCRIPTION_MODEL`.

## Relatórios

Cada execução grava `reports/<data>-<versão do prompt>.json` e `.md`. Eles ficam fora do git por
padrão; para guardar uma linha de base, use `git add -f`.

## Regras do corpus

- Só dados fictícios. Nenhum nome, documento ou relato real.
- Ao mudar um prompt, rode a eval **antes** e **depois** e anexe os dois resumos ao PR.
- O gold é um ponto de partida: se a IA acertou algo que o caso não previa, ajuste
  `camposAceitos` em vez de forçar o modelo.
- `npm test` do backend valida o corpus (campos existentes, falantes declarados, ids únicos).
