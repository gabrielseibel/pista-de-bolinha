# Pista de Bolinha

Realidade aumentada no navegador: monte uma pista de bolinhas de gude que desce da sua mesa de verdade até o chão, solte as bolinhas e tente acertar o pote.

**Jogar:** https://gabrielseibel.github.io/pista-de-bolinha/

## Como jogar
1. Abra o link no Chrome de um Android compatível com ARCore (Google Play Services para AR instalado) e toque em **Começar em AR**.
2. Aponte para a mesa e o chão e mova o celular devagar até aparecerem pontinhos.
3. Escolha a **altura** do próximo ponto e toque na tela para colocá-lo onde está o círculo. Coloque os pontos do mais alto para o mais baixo; a pista liga todos eles com curvas suaves e apoios até a superfície.
4. Toque em **Soltar** (ou **×10**). O **Pote** calcula onde a bolinha vai cair e aparece sozinho lá. Toque de novo para escolher o lugar você mesmo.

**Espiral** monta uma pista em hélice com saída e pote prontos. **Testar sem câmera** abre uma sala virtual com uma pista que sai da mesa e termina no chão.

## Como funciona
- **WebXR** (`immersive-ar` + `hit-test` + `dom-overlay`): o mapa de superfícies (células de 4 cm) diz a altura do chão e da mesa em cada ponto, para os apoios e para a bolinha saber onde quicar e de onde cair.
- **Física própria, sem engine**: no trilho, a bolinha rola em 1D ao longo da curva (aceleração de esfera maciça, 5/7·g·sen θ, com atrito de rolagem e arrasto), sobe a parede da calha nas curvas e decola em lombadas quando a velocidade passa do limite. Fora do trilho vira um corpo livre que quica, rola, cai da beirada e bate nas outras bolinhas e no pote.
- A posição do pote vem de uma simulação da própria bolinha até o pouso.
- **three.js r170**: calha gerada como malha em U ao longo de uma Catmull-Rom centrípeta, com gradiente de cor; som de rolagem contínuo e cliques sintetizados (Web Audio).

## Rodar localmente
```
python3 -m http.server 8080
```
Abra `http://localhost:8080`. O AR precisa de HTTPS no celular (o GitHub Pages já serve assim).

## Licença
three.js (MIT), incluído na pasta `vendor/` com sua licença.
