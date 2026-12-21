// What a source file is (controller, service, DTO, ...), in any of the supported languages, for the Project
// panel's inventory. File and folder names decide first; a generic name falls back to the file's first 4 KB.
export const KINDS = ['controller', 'service', 'repository', 'entity', 'dto', 'interface', 'module', 'middleware', 'error', 'validator', 'mapper', 'config', 'test', 'other'];
export const KIND_LABEL = {
  controller: 'Controllers', service: 'Services', repository: 'Repositories', entity: 'Entities / models', dto: 'DTOs / schemas',
  interface: 'Interfaces', module: 'Modules', middleware: 'Middleware / guards / filters', error: 'Errors / exceptions', validator: 'Validators', mapper: 'Mappers',
  config: 'Config / bootstrap', test: 'Tests', other: 'Other',
};

const BY_NAME = [
  ['test', /(^|[/._-])(tests?|specs?|__tests__)([/._-]|$)|(Tests?|Spec)\.[a-z]+$|_test\.(go|py)$/i],
  ['controller', /controller|(^|\/)(views|routers?|routes|endpoints|handlers?)(\/|\.[a-z]+$)/i],
  ['service', /service|(^|\/)services?\//i],
  ['repository', /repositor|(^|\/)(repos?|dao|crud)(\/|\.[a-z]+$)|Dao\.[a-z]+$/i],
  ['dto', /dtos?([/._-]|$)|Dto\.|(^|\/)schemas?(\/|\.py$)|(Request|Response|Command|Query|Envelope|Data|Params?|Payload|Body)\.[a-z]+$/i],
  ['entity', /entit(y|ies)|(^|\/)(models?|domain)(\/|\.[a-z]+$)|\.(model|schema)\.ts$/i],
  ['interface', /(^|\/)I[A-Z][A-Za-z0-9]+\.cs$|\.interface\.ts$|(^|\/)(interfaces|ports|contracts)\//],
  ['module', /\.module\.ts$|(^|\/)mod\.rs$/],
  ['middleware', /middleware|guard|filter|interceptor|\.pipe\.ts$|strategy|security|auth(entication|orization)?([/._-]|$)/i],
  ['error', /[Ee]xception|(^|\/|[-_.])errors?([-_.]|\.[a-z]+$)|Error[A-Z]?\w*\.[a-z]+$/],
  ['validator', /validat/i],
  ['mapper', /mapp(er|ing)|assembler|serializer|presenter/i],
  ['config', /config|settings|startup|program\.cs$|(^|\/)(main|app|server|index|lib)\.[a-z]+$|Application\.(java|kt)$|\.csproj$/i],
];
const BY_CODE = [
  ['controller', /@(Rest)?Controller\b|@(Get|Post|Put|Delete|Request)Mapping|\[(Api)?Controller\]|\[Http(Get|Post|Put|Delete)|@(router|app|bp|api)\.(get|post|put|delete|route)\(|APIRouter\(|#\[(get|post|put|delete)\(/],
  ['service', /@Service\b|@Injectable\(\)/],
  ['repository', /@Repository\b|extends (Jpa|Crud)Repository|DbSet</],
  ['entity', /@Entity\b|@Table\b|\(Base\):|declarative_base|models\.Model\b|#\[derive\([^)]*Queryable/],
  ['dto', /\(BaseModel\):|class-validator|#\[derive\([^)]*Deserialize|record \w+\(/],
  ['interface', /^\s*(export\s+)?(public\s+)?(interface|trait)\s+\w+|^type \w+ interface\b|\(Protocol\):|\(ABC\):/m],
];

// null: a file with nothing in it worth counting (Python package markers).
export function kindOf(rel, head = '') {
  if (/(^|\/)__init__\.py$/.test(rel) && head.trim().length < 200) return null;
  for (const [k, re] of BY_NAME) if (re.test(rel)) return k;
  for (const [k, re] of BY_CODE) if (re.test(head)) return k;
  return 'other';
}
