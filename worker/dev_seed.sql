-- Solo para crear una D1 LOCAL de desarrollo desde la exportación proporcionada.
-- No ejecutar en producción: contiene los registros actuales de tarjetas.
CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, business TEXT NOT NULL, google_url TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, logo_url TEXT, page_title TEXT, page_message TEXT);
CREATE TABLE scans (id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL, scanned_at TEXT NOT NULL);
INSERT INTO cards(id,code,business,google_url,active,logo_url,page_title,page_message) VALUES(1,'001','Bombolato','https://search.google.com/local/writereview?placeid=ChIJT4JmFHQ9rZERT60jnzMhPs8&utm_source=chatgpt.com',1,'https://images.rappi.pe/restaurants_logo/bom-1597786405123.png','¿Nos dejas una reseña?','¿Disfrutaste tu experiencia en Bombolato? Déjanos una reseña en Google.');
INSERT INTO cards(id,code,business,google_url,active,logo_url,page_title,page_message) VALUES(3,'002','El Gatito','https://search.google.com/local/writereview?placeid=ChIJg8Xf9HE9rZER1pMSljKD9eA&utm_source=chatgpt.com&pli=1',1,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRtH7FZM9Ph0cWm9zBE_SjmBj8mWbJrqov3ST2_XkUQwsJgANnYfx0rVgQ&s=10','¿Nos dejas una reseña?','¿Disfrutaste tu experiencia? Déjanos una reseña en Google.');
INSERT INTO cards(id,code,business,google_url,active,logo_url,page_title,page_message) VALUES(4,'003','Disponible','https://www.google.com/',0,NULL,NULL,NULL);
INSERT INTO cards(id,code,business,google_url,active,logo_url,page_title,page_message) VALUES(5,'004','Disponible','https://www.google.com/',0,NULL,NULL,NULL);
INSERT INTO cards(id,code,business,google_url,active,logo_url,page_title,page_message) VALUES(6,'005','Disponible','https://www.google.com/',0,NULL,NULL,NULL);
