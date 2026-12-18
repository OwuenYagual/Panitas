# Fase 0 · Decisiones para SPEC-004

Revisión del 17 de diciembre de 2026. La constitución 1.1.0 permite abordar los cinco flujos dentro de party con contratos tipados, cálculo exacto, pruebas independientes y navegación móvil. Sin excepciones de entrada.

## Cuotas y precisión

**Decisión.** Agregar las asignaciones vigentes de SPEC-003. Transportar importes y revisiones de liquidación como cadenas de dígitos, operar con bigint en TypeScript y numeric entero en SQL para sumas. Formatear mediante división y resto enteros.

**Motivo.** 016_hierarchical_party_bill_weights.sql distribuye por cuenta. Redistribuir $13.01 perdería la exclusión de Luis. El límite seguro individual de 012 no garantiza una suma segura para JavaScript.

**Alternativas.** Descartados recalcular sobre el total y convertir acumulados a Number. Preservar la asignación histórica incluso para cuentas anteriores a 016.

## Consentimiento y edición

**Decisión.** Congelar líneas por cuenta y persona al ofrecer, identificar la aceptación en representación del grupo y resolver todos los comandos bajo bloqueo de la Salida. Comparar las cuotas antes y después de una edición. Advertir mediante vista previa vinculada a ambas revisiones.

**Motivo.** La mutación de 016 elimina y reinserta asignaciones. Referenciarlas con borrado en cascada perdería compromisos válidos. Una única columna de pagador por participante tampoco representa dos cuentas cubiertas por personas diferentes.

**Alternativas.** Descartados bloquear la edición tras el primer pago, transferir parcialmente y permitir que el anfitrión firme por ambas partes. Mantener historial con invalidación individual de líneas confirmadas.

## Cierre e historial

**Decisión.** Añadir FINALIZED y finalize_party desde cualquier fase abierta. Congelar nombres y detalle contable en la transacción de cierre. Usar la misma lectura para historial y resumen.

**Motivo.** La migración 007 reserva close_party al ingreso. get_party_bills exige pesos confirmados y los perfiles pueden cambiar. Una Salida vacía también puede finalizar.

**Alternativas.** Descartados reutilizar el cierre de ingreso y reconstruir el historial desde perfiles vivos.

## Autorización y sincronización

**Decisión.** Conservar las escrituras por funciones de 008 y 016. Limitar privilegios, validar identidad y rol en cada operación y aplicar [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) a las lecturas. Fijar search_path y permisos de ejecución según la guía de [funciones de Supabase](https://supabase.com/docs/guides/database/functions).

**Motivo.** El cliente demo y el real deben producir el mismo estado observable. Usar [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes) como señal de relectura autorizada siguiendo SupabasePartyBillsAdapter. Una revisión por Salida permite recuperar eventos omitidos.

**Alternativas.** Descartados confiar en botones ocultos, publicar el registro privado de comandos o aplicar transferencias localmente por cada evento recibido.

## Presentación y pruebas

**Decisión.** Mantener PartyHomeComponent y la ruta protegida. Compartir un texto ya preparado durante el toque siguiendo [Navigator.share](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share). Separar cancelación, error y copia manual.

**Motivo.** shareInvitation ya usa capacidades del navegador, pero el resumen debe excluir el enlace de acceso. TestBed y Vitest cubren comportamiento y contratos. La geometría y el menú nativo se comprueban en navegador real.

**Alternativas.** Descartados una ruta paralela para Perfil, una biblioteca adicional y usar jsdom como prueba de solapamiento visual.

Las decisiones anteriores resuelven las dependencias de diseño. Los ensayos de entrega en tiempo real requieren un entorno de prueba configurado.
