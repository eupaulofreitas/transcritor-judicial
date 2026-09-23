# ADR-0003: Validação Algorítmica da Numeração Única do CNJ

## Status
**Aprovado** (Fase de Fundação)

## Contexto
O Poder Judiciário brasileiro adota a Numeração Única de Processos estabelecida pela Resolução nº 65/2008 do Conselho Nacional de Justiça (CNJ).
A estrutura padronizada consiste em 20 dígitos numéricos no formato:
`NNNNNNN-DD.AAAA.J.TR.OOOO`
Onde:
- `NNNNNNN` (7 dígitos): Número sequencial do processo no ano e na unidade de origem.
- `DD` (2 dígitos): Dígitos verificadores baseados no algoritmo **Módulo 97 Base 10** (norma ISO 7064).
- `AAAA` (4 dígitos): Ano de distribuição do processo.
- `J` (1 dígito): Identificador do segmento do Poder Judiciário (1: STF, 2: CNJ, 3: STJ, 4: JF, 5: JT, 8: JE/TJ, 9: JM).
- `TR` (2 dígitos): Tribunal ou circunscrição judiciária.
- `OOOO` (4 dígitos): Unidade de origem / Vara / Cartório.

A inclusão de um número de processo incorreto em uma transcrição jurídica pode contaminar bancos de dados e prejudicar cruzamentos com os tribunais (DataJud/DJEN).

## Decisão
Implementar a validação algorítmica do CNJ diretamente na camada de domínio (`src/domain/validation/transcription-schemas.ts`) com as seguintes especificações:

1. **Algoritmo Módulo 97 Base 10 Nativo em TypeScript**:
   - Reorganização dos blocos conforme a Resolução CNJ nº 65:
     `NNNNNNNAAAAJTROOOODD`
   - Cálculo via inteiros de precisão arbitrária (`BigInt`) nativos do JavaScript/Node.js, verificando se `rearranged % 97n === 1n`.
2. **Rejeição Estrita de Sequências Fictícias**:
   - Rejeição de números com todos os dígitos idênticos (ex.: `1111111-11.1111.1.11.1111`).
3. **Funções Puras de Normalização e Formatação**:
   - `normalizeProcessNumber`: Elimina caracteres não numéricos para armazenamento uniforme de 20 dígitos.
   - `formatCnjProcessNumber`: Aplica a máscara padrão `NNNNNNN-DD.AAAA.J.TR.OOOO`.
4. **Independência de Pacotes Externos**:
   - Nenhuma biblioteca externa necessária; zero risco de supply-chain vulnerável ou obsolescência.

## Consequências
- Garantia matemática de consistência em números de processos vinculados a transcrições.
- Testes unitários com cobertura total de casos válidos e inválidos.
