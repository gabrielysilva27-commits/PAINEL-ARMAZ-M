# Agente Logística - Promax V3

O Agente Logística automatiza rotinas do Promax e sincroniza relatórios com o Painel Armazém.

Fluxo real validado em setembro/2026:

Promax no Microsoft Edge (Modo IE) -> atalho 02.05.01 -> filtros -> Visualizar -> CSV -> arquivo .csv.inf -> Painel Armazém -> cruzamento físico x sistema.

## Computadores autorizados

Existe um único Agente Puxada lógico, com dois computadores autorizados:

- PC Logística
- PC ADM

Cada computador possui seu próprio token. A fila é compartilhada e o primeiro computador disponível assume a sincronização com lease atômico.

## Regras do relatório

- Relatório: 02.05.01
- Armazém: 1 a 1
- Depósito: 1 a 1
- Operação: 251 a 314
- Item, fornecedor, tipo de movimento e mapa permanecem nos padrões do Promax
- Movimentações automáticas do dia: permanece como padrão da tela
- Tipo de data: Entrega
- Data inicial: calculada pelo Painel conforme a carreta mais antiga pendente
- Data final: dia da sincronização

## Como a V2 opera o Promax

A V2 não usa Playwright e não inicia o Edge com depuração remota.

Ela usa o **IEDriver oficial do Selenium** para controlar o Microsoft Edge em **Modo Internet Explorer**, compatível com o Promax legado. Isso evita o problema em que a tela apenas atualizava ao clicar em Visualizar quando o navegador era aberto com depuração remota.

O agente mantém a sessão do Edge durante sua execução. O usuário deve manter o Promax autenticado no Edge do computador.

## Rotinas Control Tower · Desmembramento de Vales

A consulta **03.05.26 — Relatório de Vales** usa a data operacional fixada pela Control Tower. Após o recebimento do arquivo, a Control Tower agenda automaticamente a rotina complementar **03.11.29 — Escala de Equipe**, reutilizando exatamente a mesma data.

A 03.11.29 seleciona **Classificação = Geral**, preenche Data inicial e final com a data de referência da tarefa, mantém os filtros amplos/default de Mapa, Placa e Região, aciona Visualizar e captura o CSV. As duas rotinas geram registros e arquivos separados no módulo Desmembramento de Vales. Uma falha na Escala de Equipe não remove o arquivo de vales já recebido.

## Download CSV

O Promax gera arquivos com extensão `.csv.inf`. Apesar da extensão, o conteúdo é CSV separado por ponto e vírgula e codificado em Windows-1252.

O agente tenta primeiro baixar o arquivo diretamente usando a sessão autenticada do Promax. Se o Promax exigir a barra de download do Edge, o agente aciona Salvar e monitora a pasta Downloads.

## Consolidação

O arquivo é consolidado por:

Fornecedor + NF/Documento + Código do produto

As operações positivas entre 251 e 314 são somadas antes do cruzamento.

## Instalação

1. No Painel Armazém, abra ADM -> Agente Puxada.
2. Gere o token do computador correto.
3. Extraia o pacote portátil.
4. Abra AgentePuxada.exe.
5. Cole o token.
6. Deixe "Iniciar automaticamente com o Windows" marcado.
7. Clique em "Calibrar Promax" apenas para abrir o Edge normal e fazer login no Promax.
8. Clique em "Iniciar agente".

Não são necessários PowerShell, Node.js instalado, permissões de administrador, ChatGPT aberto ou token da OpenAI.

## Segurança

O token é protegido pelo DPAPI do Windows e fica vinculado ao usuário local.

Se AppLocker, WDAC ou outra política corporativa bloquear AgentePuxada.exe ou IEDriverServer.exe, a liberação deve ser feita pela TI. O agente não tenta contornar proteções corporativas.

## Diagnóstico

Logs:

- app\logs\agent.log
- app\logs\iedriver.log

Versão do agente: 3.2.282

## Atualização automática

A partir da V3, o agente consulta o backend do Painel a cada inicialização e periodicamente. Quando existe uma versão nova, baixa somente os arquivos publicados para aquela versão, valida SHA-256, aplica em staging e executa um health check local antes de efetivar. Se o health check falhar, restaura automaticamente os arquivos anteriores e reinicia a versão conhecida como boa.

A pasta `data` nunca é substituída pelo atualizador, preservando token, identidade ADM/PUXADA e estado local. O painel ADM mostra versão instalada, versão publicada e estado da atualização.


## Ponte de presença com a CONTROL TOWER

A partir da versão 3.2.263, o agente também envia um heartbeat independente para a CONTROL TOWER usando o mesmo token já cadastrado para o computador no Painel Armazém. Essa primeira integração apenas identifica o computador e informa versão, sessão do Promax e estado de calibração. Ela não altera nem consome a fila de Puxada.

As tarefas de Desmembramento de Vales terão uma fila própria no backend da CONTROL TOWER. O código de coleta PCF, as regras de desmembramento e a impressão serão adicionados e homologados como uma rotina separada antes de habilitar qualquer execução automática.


## CONTROL TOWER — 03.05.26 · Relatório de Vales

A versão 3.2.264 adiciona uma fila de tarefas independente para a CONTROL TOWER, sem alterar a fila de Puxada do Painel Armazém.

A primeira rotina suportada é **03.05.26 — Relatório de Vales**:
- Classificação: Vale.
- Data inicial/final: D-1, calculada para America/Sao_Paulo.
- Caixa: 0 a 99999.
- Vale: 0 a 999999.
- Quebra Página: desmarcada.
- Verifica os valores dos filtros antes de acionar Visualizar.
- Tenta capturar CSV; usa PDF como alternativa se essa for a única saída oferecida.

O arquivo bruto é enviado ao armazenamento privado da CONTROL TOWER. Esta primeira etapa **não cruza equipes, não desmembra os vales e não imprime documentos finais**. O cabeçalho e a estrutura do relatório serão homologados com a primeira exportação real, antes da próxima rotina.

A tarefa só é executada quando o desktop está desbloqueado e inativo pelo período de segurança já utilizado pelo agente. A mesma instalação e os mesmos tokens do PC ADM e PC Logística são reaproveitados.


## Correções da versão 3.2.271

- A captura de download do Edge também procura as barras de exportação das rotinas 03.05.26 e 03.11.29.
- A falha de captura registra os nomes de arquivos recentes localizados nas pastas verificadas.
- A rotina 03.11.29 atualiza a árvore de acessibilidade entre o preenchimento da Data inicial e da Data final e valida os dois campos com uma leitura nova antes de visualizar.


## Correções da versão 3.2.272

- As datas da Escala de Equipe são lidas e preenchidas por meio do elemento UIA/MSAA editável ascendente, não apenas do fragmento retornado pelo ponto central.
- A rotina registra a etapa específica que falhou ao preencher ou confirmar Data inicial/Data final, para evitar um erro genérico sem evidência.


## Correções da versão 3.2.273

- Ao procurar atalhos, o agente ignora janelas de relatório 03.05.26 e 03.11.29 que tenham permanecido abertas após uma falha, evitando confundir a página de relatório com a tela inicial do Promax.


## Correções da versão 3.2.274

- A rotina 03.11.29 localiza Data Inicial e Data Final como um par de campos editáveis na mesma linha, à direita do rótulo Data; evita associar campos próximos de Mapa, Placa ou Região.
- O diagnóstico informa a posição (retângulo) do campo Data final e o valor lido antes da tentativa, além da contagem de campos da mesma linha.


## Correções da versão 3.2.275

- Adiciona a rotina Promax 03.03.22 — Relatório de Prestação de Contas, vinculando a data ao mesmo relatório de vales/escala.
- Configura Mapa 0–999999, Caixa 0–99999 e a data operacional.
- Seleciona e verifica Mapas Liberados; Lista Descartável desmarcada; Lista Produtos marcada; Somente Resumo desmarcado; Mapas Atualizados marcado.
- Tenta capturar o formato PCF primeiro, com CSV/PDF como alternativas, sem marcar a tarefa como concluída antes do arquivo ser salvo e enviado.


## Correções da versão 3.2.276

- Corrige a validação ISO da data da rotina 03.03.22.
- Corrige os padrões de identificação dos arquivos PCF/CSV/PDF e a separação de linhas CSV, evitando escapes duplicados.
- Preserva os filtros e as seleções exatas homologadas para a tela Rel. de Prestação de Contas.


## Correções da versão 3.2.277

- A detecção da janela 03.03.22 reconhece o título real do Promax, que exibe "Rel. de Prestação de Contas" (abreviado com ponto), além da forma extensa e do código.
- A identificação da janela também aceita IEFrame, quando o modo do navegador expõe esse tipo de janela.
- A exclusão de janelas de relatório da busca da página inicial e o detector de janelas de download reconhecem a mesma abreviação.


## Correções da versão 3.2.278

- Corrige a seleção do rádio **Liberados** e dos checkboxes da 03.03.22 quando o Promax omite esses controles da árvore UIA/MSAA.
- Adiciona fallback de coordenadas relativas à janela, limitado aos cinco pontos confirmados pela imagem; o clique só é aceito quando o controle é identificado como rádio/checkbox e o estado final é lido e confirmado.
- Amplia as tentativas de leitura do atalho 03.03.22 para permitir que os controles carreguem antes da seleção.


## Correções da versão 3.2.279

- Adiciona leitura visual local do ponto central do rádio **Liberados** como alternativa quando o Promax não fornece o estado do controle por UIA/MSAA.
- O agente só considera o rádio marcado após confirmar o ponto escuro no centro; se estiver desmarcado, clica e confirma novamente antes de prosseguir.


## Correções da versão 3.2.280

- Acrescenta diagnóstico ao fallback visual de Mapas Liberados: contagem de pixels escuros antes/depois, quantidade de amostras válidas e coordenada central usada.
- Não altera a seleção se o estado não puder ser lido e confirmado; o erro passa a permitir distinguir deslocamento de clique e critério de leitura.


## Correções da versão 3.2.281

- Corrige o deslocamento do fallback geométrico da tela 03.03.22 após diagnóstico real do ADM: o ponto anterior era aproximadamente 3 px à esquerda e 6 px abaixo do centro do rádio Liberados.
- Ajusta as posições relativas do rádio e dos quatro checkboxes para a moldura real do navegador observada no diagnóstico.
- Mantém a leitura de pixels antes/depois do clique e o registro de coordenadas/amostras para confirmar o estado.


## Correções da versão 3.2.282

- Preserva o posicionamento corrigido do rádio **Liberados** e das quatro caixas de preferência.
- Quando o Promax não expõe um checkbox pela árvore UIA/MSAA, o agente lê o interior da caixa por pixels locais, identifica o marcador de seleção, e só clica se o estado estiver diferente do desejado.
- Após o clique, confirma o estado visual; registra contagem de pixels, amostras válidas e coordenadas em caso de divergência.
- Mantém a ordem de execução: preferências → mapa/caixa → data → verificação integral → Visualizar.


## Correção da versão 3.2.303 — divergência de motorista nos PCFs

- Quando o motorista do mapa divergir entre o relatório 03.05.26 e a Escala 03.11.29, o agente interrompe a geração antes de produzir ou enviar qualquer PCF.
- O painel passa a apresentar o mapa, a placa, o valor, os títulos e os dois motoristas identificados nas fontes.
- A geração só é retomada após o usuário escolher explicitamente qual fonte prevalecerá em cada mapa divergente.
- A escolha é registrada no histórico do fluxo e aplicada aos metadados e ao PCF; ajudantes e rateios permanecem conforme as regras existentes.
