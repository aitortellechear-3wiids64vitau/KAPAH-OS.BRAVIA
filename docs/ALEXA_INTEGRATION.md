# Integración Oficial con Amazon Echo Dot 4 (Alexa)

## Restricción técnica honesta
- El Amazon Echo Dot 4 **no expone su micrófono como periférico genérico** para captura continua externa, y su firmware oficial solo responde a la palabra de activación nativa de Amazon (**"Alexa"** / **"Echo"** / **"Amazon"** / **"Ziggy"**), no a `"Kapah"` de forma nativa sin skill.
- Por ello, la escucha continua de la palabra **`"Kapah"`** se ejecuta de forma local en el MacBook Pro M1 Pro, iPhone o navegador autorizado, mientras el Echo Dot 4 conserva el 100 % de sus funciones originales mediante una **Alexa Custom Skill**.

## Configuración en Alexa Developer Console
1. Crea una Skill personalizada en español (`es-ES`) con nombre de invocación `kapah`.
2. Importa el modelo de interacción desde `/integrations/alexa/skill-model.json`.
3. Configura el *Endpoint HTTPS* apuntando a `https://TU_DOMINIO_O_TUNEL/api/integrations/alexa/skill`.
4. Define `ALEXA_WEBHOOK_SECRET` en `.env` si además envías comandos desde Home Assistant o rutinas hacia `/api/integrations/alexa/webhook` con cabecera `x-kapah-alexa-secret`.

## Frases soportadas
- *"Alexa, dile a kapah que active kapah"*
- *"Alexa, dile a kapah que active modo descanso"*
- *"Alexa, dile a kapah que consulte mi rutina"*
- *"Alexa, dile a kapah cuándo pasa el siguiente autobús"*
