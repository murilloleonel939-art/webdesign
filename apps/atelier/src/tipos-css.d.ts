// Declaración para poder importar la hoja de estilos como texto en el servidor.
declare module "*.css" {
  const contenido: string;
  export default contenido;
}
