# KAPAH Vision — Política Técnica de Privacidad Local

1. **Procesamiento 100 % local**: El acceso a la webcam USB (`getUserMedia`) ocurre exclusivamente en la sesión local del dispositivo autorizado.
2. **Cero grabación persistente**: No se almacenan secuencias de vídeo ni fotografías automáticas en `kapah.db` ni en disco.
3. **Cero envío externo**: Los fotogramas de cámara nunca se envían a servidores externos ni a APIs externas sin acción explícita del usuario.
4. **Identidad únicamente con consentimiento**: El reconocimiento de presencia/identidad de **Aitor** permanece desactivado hasta habilitar el consentimiento explícito en la interfaz, y nunca identifica a terceras personas.
5. **Kill-switch inmediato**: El interruptor visual detiene todas las pistas (`MediaStreamTrack.stop()`) y libera el hardware de cámara de forma instantánea.
