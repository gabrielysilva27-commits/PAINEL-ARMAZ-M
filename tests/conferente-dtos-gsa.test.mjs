import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const portal = fs.readFileSync(new URL('../conferente/index.html', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../conferente/dtos-gsa/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../conferente/dtos-gsa/styles.css', import.meta.url), 'utf8');

const forms = [
  ['DTO - Abastecimento de Diesel', '1FAIpQLSduRGr9vZZGBnrmX49AiOqh0X8uq3alq3jU1A-i6L496LNFtg'],
  ['DT0 - Abastecimento de GLP', '1FAIpQLSdBLNrWtZ7ynLL4gNX6QOTqiPiwlw--PBWC6SJezzUJi9HdHQ'],
  ['DT0 - Repack', '1FAIpQLSeWPwU5hdq6r_VU_UODBcDSbevPv5pU2Qs3Vlg3jBT-5D508g'],
  ['DTO - Uso de Paleteira', '1FAIpQLSeW3WBEtq4Bgr3PhFxOgOhA2AAB0NcSdqn8BjYv27v7xjDydw'],
  ['DTO - Carregamento e Descarregamento', '1FAIpQLSd19VvfRKT9PcP-bkmrgkXiUOEwwACjefMTHroO9QwfJuR9Bg'],
  ['DTO - Manuseio de Chopp', '1FAIpQLScvZaCAVAPeqWL-FswKZUpOCSaegiQNMr71B2aZ4jdu-80JOg'],
  ['DTO - Conserto de Pallet', '1FAIpQLScb6tGFa7Bgapgg1l8OLL1SKz3QXGhOO7FKx6hWWS9AJPJxGg'],
  ['DTO - CONTROLE DE CHAVES', '1FAIpQLSdpFSyeLM820UBd-k684nB0ztvCWN1cPy57Yb_67w1frFq_JA'],
  ['Gabarito De Segurança no Armazém (GSA)', '1FAIpQLSe54mbk2g3dQ3O9x4ahBQx8e0tBxLKAT9Jlzr8epJS4-jhfag']
];

test('Portal do Conferente apresenta o novo módulo DTOs/GSA', () => {
  assert.match(portal, /href="dtos-gsa\/"/);
  assert.match(portal, /DTOs \/ GSA/);
  assert.match(portal, /DTOs\/GSA não exige PIN/);
});

test('Página pública contém os nove títulos e seus respectivos destinos', () => {
  for (const [title, id] of forms) {
    assert.ok(page.includes(title), `Título ausente: ${title}`);
    assert.ok(page.includes(id), `ID de formulário ausente: ${id}`);
  }
  assert.equal((page.match(/class="form-link/g) || []).length, 9);
});

test('Links externos abrem em nova aba com proteção e a página não carrega autenticação', () => {
  assert.equal((page.match(/target="_blank" rel="noopener noreferrer"/g) || []).length, 9);
  assert.doesNotMatch(page, /portal-pin\.js|pinInput|conferencerSelect|loginForm/i);
  assert.match(page, /href="\.\.\//);
});

test('Layout mantém foco visível e comportamento responsivo', () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media\(max-width:520px\)/);
  assert.match(css, /prefers-reduced-motion/);
});

test('Página DTOs/GSA não exibe o cartão introdutório grande', () => {
  assert.doesNotMatch(page, /class="intro"|Qual formulário deseja acessar|Escolha uma opção abaixo|Acesso público · Não precisa de PIN/);
  assert.doesNotMatch(css, /\.intro\{|\.access-note\{/);
  assert.match(css, /\.link-group\{margin-top:8px\}/);
  assert.match(page, /href="\.\.\/"/);
});
  

test('Ronda de Qualidade e Abastecimento de Diesel apontam para formulários distintos', () => {
  const heading = portal.indexOf('<h2>Ronda de Qualidade</h2>');
  assert.ok(heading >= 0, 'Cartão da Ronda de Qualidade ausente');
  const cardStart = portal.lastIndexOf('<a class="module-card"', heading);
  const cardEnd = portal.indexOf('</a>', heading) + 4;
  const qualityCard = portal.slice(cardStart, cardEnd);
  const qualityUrl = 'https://docs.google.com/forms/d/1fK8wYB8DWs6JYXnvSQ4z7ydx5mamvqLlaqrnOYVIkzw/viewform';
  const dieselId = '1FAIpQLSduRGr9vZZGBnrmX49AiOqh0X8uq3alq3jU1A-i6L496LNFtg';
  assert.ok(qualityCard.includes(qualityUrl), 'Ronda deve abrir seu formulário original');
  assert.ok(!qualityCard.includes(dieselId), 'Ronda não pode abrir o DTO de Diesel');
  assert.ok(page.includes(dieselId), 'O DTO de Diesel deve manter seu próprio destino');
});

test('Todos os módulos internos do Portal do Conferente apontam para rotas próprias', () => {
  for (const route of ['../conciliacao/', 'placas/', '../blitz/', '../bo/', '../recebimento/', '../temperatura/', 'dtos-gsa/']) {
    assert.ok(portal.includes('href="' + route + '"'), 'Rota ausente: ' + route);
  }
});

const portalCss = fs.readFileSync(new URL('../conferente/styles.css', import.meta.url), 'utf8');

test('Portal do Conferente mantém apenas as descrições e usa cartões compactos', () => {
  assert.doesNotMatch(portal, /Selecione uma rotina|class="module-actions"/);
  assert.match(portal, /Receba os produtos do controle e reconte por palete/);
  assert.match(portal, /DTOs \/ GSA/);
  assert.match(portalCss, /padding:14px 15px/);
  assert.match(portalCss, /width:40px;\s*height:40px/);
  assert.doesNotMatch(portalCss, /\.module-actions/);
});
