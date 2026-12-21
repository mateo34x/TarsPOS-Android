# TARS POS y TARS PET — compilaciones 2026-12-20

Esta rama conserva las compilaciones móviles reproducibles de TARS POS y
TARS PET. Cada binario se genera directamente desde el commit indicado, se
valida en CI y se publica junto con `SHA256SUMS` en `builds/2026-12-20/`.

## TARS POS

- Fuente: `production/pos-integration`
- Commit fijado: `77b37c6f0305e464cbffc9779b51913b8fe5355c`
- Android: `TARS-POS-Android-v100-77b37c6.apk`
- iOS: `TARS-POS-iOS-77b37c6-unsigned.ipa`

### Cambios y adiciones

- La IA pasa a ser la única entrada conversacional de producción; se elimina
  la respuesta duplicada del diálogo heredado.
- Se endurece el análisis de planes de IA y la recuperación segura de
  respuestas Gemma malformadas.
- Se priorizan recordatorios, cancelaciones y borradores transaccionales antes
  de la conversación libre.
- Se amplía el reconocimiento semántico de cancelaciones y confirmaciones con
  puntuación natural.
- Se conserva el texto natural redactado para interpretación, ocultando las
  palabras extraídas de formularios con datos privados.
- Se mantienen escalamiento humano, adjuntos, promociones/políticas publicadas
  y límites locales de consultas con cobertura de regresión.

## TARS PET

- Fuente: `production/pet-integration`
- Commit fijado: `c07837cc59deb1da49ba0c43246054aab9b6b96d`
- Android: `TARS-PET-0.0.25-natural-ai.apk`
- iOS: `TARS-PET-0.0.25-natural-ai-unsigned.ipa`

### Cambios y adiciones

- Se conserva de forma segura el lenguaje natural completo del cliente para
  la interpretación de IA, sin exponer valores privados.
- Se agrega cobertura de QA para solicitudes naturales sin frases rígidas.
- Se reparan y verifican las fuentes publicadas de inteligencia y sus pruebas.
- Se prioriza el servicio PET solicitado explícitamente al consultar
  disponibilidad, sin mutar reservas.
- Se refuerzan las respuestas contra promociones, precios o disponibilidad no
  verificados.
- Se mantienen el escalamiento humano, el tratamiento seguro de adjuntos y la
  persistencia de promociones/políticas con regresiones aisladas.

## Instalación

Los APK son compilaciones `debug` firmadas por Android para QA. Los IPA se
generan deliberadamente sin firma y deben firmarse con el certificado vigente
antes de instalarlos, por ejemplo mediante SideStore.

