-- Aidi Business (formerly Finvry): company money accounts on the wealth client list are tagged "Aidi Business".
UPDATE wm.clients SET tag = 'Aidi Business' WHERE tag = 'Finvry';
