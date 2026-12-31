CREATE TABLE ventas (
    id UUID PRIMARY KEY,
    venta_externa_id VARCHAR(50) NOT NULL UNIQUE,
    vendedor_id VARCHAR(50) NOT NULL,
    monto_venta NUMERIC(15,3) NOT NULL,
    fecha_compra TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    estado VARCHAR(50) NOT NULL,
    registro_interno_id VARCHAR(100) NULL,
    ultimo_error TEXT NULL,
    contador_intentos INTEGER NOT NULL DEFAULT 0,
    fecha_ultimo_intento TIMESTAMPTZ(6) NULL,
    fecha_siguiente_intento TIMESTAMPTZ(6) NULL,
    procesando_desde TIMESTAMPTZ(6) NULL,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ(6) NULL
);

CREATE TABLE registros_internos (
    id UUID PRIMARY KEY,
    venta_externa_id VARCHAR(50) NOT NULL UNIQUE,
    vendedor_id VARCHAR(50) NOT NULL,
    monto_venta NUMERIC(15,3) NOT NULL,
    fecha_compra TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
