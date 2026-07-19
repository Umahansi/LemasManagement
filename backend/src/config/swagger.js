"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.darkStyle = exports.swaggerSpec = exports.swaggerUi = void 0;
const swagger_ui_express_1 = __importDefault(require("swagger-ui-express"));
exports.swaggerUi = swagger_ui_express_1.default;
const swagger_jsdoc_1 = __importDefault(require("swagger-jsdoc"));
const swagger_themes_1 = require("swagger-themes");
const theme = new swagger_themes_1.SwaggerTheme();
const darkStyle = theme.getBuffer(swagger_themes_1.SwaggerThemeNameEnum.CLASSIC);
exports.darkStyle = darkStyle;
const options = {
    definition: {
        openapi: '3.0.0',
        info: {
            title: 'Lemas Management API',
            version: '1.0.0',
            description: 'Property Management System API'
        },
        servers: [
            {
                url: 'http://localhost:5000'
            }
        ]
    },
    apis: ['./src/features/**/*Route.ts']
};
const swaggerSpec = (0, swagger_jsdoc_1.default)(options);
exports.swaggerSpec = swaggerSpec;
//# sourceMappingURL=swagger.js.map