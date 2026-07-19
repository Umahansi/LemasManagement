import swaggerUi from 'swagger-ui-express';
import swaggerJsdoc from 'swagger-jsdoc';
import {SwaggerTheme,SwaggerThemeNameEnum} from 'swagger-themes';

const theme = new SwaggerTheme();
const darkStyle = theme.getBuffer(SwaggerThemeNameEnum.CLASSIC);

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
}

const swaggerSpec = swaggerJsdoc(options);
export { swaggerUi, swaggerSpec, darkStyle };