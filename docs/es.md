# Enchufes Wi-Fi D-Link

Controle desde Gladys los enchufes Wi-Fi D-Link de la gama mydlink Home, a
través de su API local HNAP: sin cuenta mydlink ni nube.

| Modelo   | En Gladys                                                                    |
| -------- | ---------------------------------------------------------------------------- |
| DSP-W215 | Interruptor (encendido/apagado), potencia, energía y temperatura del enchufe |
| DSP-W110 | Interruptor (encendido/apagado)                                              |

Los demás enchufes HNAP de la familia funcionan igual: la integración lee lo
que ofrece cada enchufe en su propia lista de módulos.

> **Desarrollada sin el hardware: sus comentarios son bienvenidos.** Esta
> integración se escribió a partir del protocolo que usan Home Assistant
> (biblioteca pyW215) e ioBroker.mydlink, y se probó contra un enchufe simulado
> que comprueba las firmas como uno real y responde con las respuestas que
> esos proyectos registraron de un DSP-W215. Cuéntenos cómo funciona con el
> suyo: https://github.com/guim31/gladys-dlink-plugs/issues

## Lo que necesita

- Gladys 5.1 o posterior.
- Enchufes D-Link configurados en su Wi-Fi con la aplicación mydlink Home, en
  la misma red local que Gladys.
- El código PIN de cada enchufe: 6 cifras impresas debajo del enchufe (y en la
  tarjeta de la caja).
- Los DSP-W115 y DSP-W118 con un firmware reciente usan otro protocolo
  (WebSocket): no son compatibles, la búsqueda lo indica.

## Instalación

1. En Gladys, abra **Integraciones** e instale **D-Link Wi-Fi plugs** desde la
   tienda (o **Instalar desde GitHub** con
   `https://github.com/guim31/gladys-dlink-plugs`).
2. En **Códigos PIN de los enchufes**, introduzca el código PIN de cada
   enchufe, separados por comas. La integración encuentra qué código abre cada
   enchufe.
3. Abra la pestaña **Descubrir**: los enchufes de la red se encuentran solos
   (mDNS, retransmitido por Gladys). Añada los que quiera.
4. ¿No se encuentra un enchufe (otra subred, mDNS filtrado)? Introduzca su
   dirección IP en **Direcciones IP de los enchufes** y ejecute **Buscar
   enchufes D-Link**. Asígnele una dirección fija en su router.

Ajustes:

- **Códigos PIN de los enchufes**: un campo secreto, que nunca se vuelve a
  mostrar. Para añadir un enchufe, introduzca de nuevo todos los códigos.
  Para que ningún enchufe bloquee sus conexiones tras códigos erróneos, cada
  enchufe recibe un código cada vez, con 30 segundos de intervalo tras un
  rechazo: con varios códigos, encontrar todos los enchufes puede tardar unos
  minutos. El código que abrió un enchufe se recuerda (hasta que se reinicia
  la integración) y se prueba primero.
- **Direcciones IP de los enchufes**: opcional, separadas por comas; `:port`
  solo si el enchufe no escucha en el puerto 80.
- **Intervalo de actualización**: frecuencia de lectura de cada enchufe
  añadido (10 s, 30 s, 1 min, 2 min o 5 min; 30 s por defecto). Home Assistant
  los lee cada 2 minutos.
- **Idioma de los nombres de funciones**: se usa al añadir un enchufe.

## Los dispositivos en Gladys

Cada enchufe añadido tiene:

- **Encendido/apagado**: el enchufe.
- **Potencia** (DSP-W215): la potencia consumida en este momento, en W.
- **Energía** (DSP-W215): el contador de energía del enchufe, en kWh. Según el
  firmware, el contador puede volver a cero al inicio del periodo configurado
  en la aplicación mydlink (cada mes, por ejemplo).
- **Temperatura del enchufe** (DSP-W215): la temperatura en el interior del
  enchufe, en °C, no la de la habitación.

El nombre del dispositivo es el que se le dio en la aplicación mydlink;
cámbielo en Gladys si lo desea. Una pulsación en el botón del enchufe o una
programación de mydlink llega a Gladys en la lectura siguiente. La insignia de
cada enchufe indica si responde (local) o no (inalcanzable). Cada enchufe se
reconoce por su dirección MAC: cuando cambia su dirección IP, la integración
lo vuelve a encontrar por mDNS.

## Widget del panel

**Enchufes D-Link**: todos los enchufes D-Link de un vistazo, con su estado,
la potencia consumida (DSP-W215) o «no responde», y un botón **Apagar todo**
(con confirmación) para cuando sale de casa o se va a dormir.

Ajustes del widget: **Enchufes mostrados** (déjelo vacío para todos, 10 como
máximo) y **Mostrar el botón Apagar todo**.

## Escenas

### Disparadores

- **Un enchufe D-Link deja de responder**: dos lecturas seguidas sin respuesta
  (desenchufado, corte de luz, Wi-Fi perdido). Filtro opcional por enchufe; la
  variable `name` contiene su nombre.
- **Un enchufe D-Link vuelve a responder**: el enchufe vuelve tras dejar de
  responder.

No se dispara nada para un enchufe que ya era inalcanzable cuando arrancó la
integración.

### Acciones

- **Conmutar un enchufe D-Link**: lo apaga si está encendido y lo enciende si
  está apagado, tras leerlo (se tiene en cuenta una pulsación en su botón).
  Salida: `on`.

Encender o apagar un enchufe usa la acción de escena habitual de Gladys sobre
su función **Encendido/apagado**; un umbral sobre la **Potencia** (una
lavadora que termina) usa la condición habitual sobre el dispositivo.

### Ideas de escenas

- La lavadora ha terminado: la **Potencia** baja de 3 W, enviar un mensaje.
- **Un enchufe D-Link deja de responder** en el enchufe del congelador: enviar
  un mensaje.
- Un botón Zigbee: **Conmutar un enchufe D-Link** de la lámpara del salón.

## Solución de problemas

- **«Ningún código PIN coincide»** en el informe de búsqueda: compruebe los
  códigos de **Códigos PIN de los enchufes** (6 cifras debajo de cada enchufe).
- **No aparece en Descubrir**: compruebe que el enchufe está en la misma red
  que Gladys y luego introduzca su dirección IP en los ajustes.
- **«No compatibles»**: un DSP-W115 o DSP-W118 con firmware reciente, que ya no
  usa HNAP.
- **«No responde»**: el enchufe está desenchufado, fuera del alcance del Wi-Fi
  o tiene una nueva dirección IP; la integración lo vuelve a buscar cada 10
  minutos. Una dirección fija en el router lo evita.
- Registros: configure `LOG_LEVEL=debug` en la integración para ver la causa de
  cada petición fallida.

## Límites

- Solo red local: la nube mydlink nunca se usa.
- Los enchufes se leen, no avisan: un cambio hecho en el enchufe llega a Gladys
  en la lectura siguiente.
- Las programaciones y los demás ajustes se quedan en la aplicación mydlink.
- Firmwares antiguos del DSP-W215 (1.x, el «legacy protocol» de Home
  Assistant): puede faltar la potencia; actualice el enchufe en la aplicación
  mydlink.
- Desarrollada sin el hardware (ver más arriba).

D-Link y mydlink son marcas de D-Link Corporation. Esta integración no está
afiliada a D-Link ni cuenta con su aprobación.
