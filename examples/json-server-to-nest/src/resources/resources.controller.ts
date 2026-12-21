import { All, BadRequestException, Body, Controller, Delete, Get, Head, NotFoundException, Param, Patch, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DbService, isItem, Item } from '../db/db.service';
import { listParams, queryOf } from '../db/query';
import { indexPage } from '../http/index-page';
import { sendJson, sendText } from '../http/send';
import { ResourcesService } from './resources.service';

// Handlers answer through `res` because json-server's bytes are not Nest's: two-space JSON, no charset, and
// GET /count answers the number 3 as JSON.
@Controller()
export class ResourcesController {
  constructor(
    private readonly resources: ResourcesService,
    private readonly db: DbService,
  ) {}

  private static body(body: unknown): Item {
    if (!isItem(body)) throw new BadRequestException('Body must be a JSON object');
    return body;
  }

  private static found(res: Response, data: unknown, status = 200) {
    if (data === undefined) throw new NotFoundException();
    sendJson(res, status, data);
  }

  // tinyhttp runs every route for HEAD: after GET it reaches POST /:name or PUT /:name/:id, which find no body.
  // Declared before the GET routes, which Express would otherwise use for HEAD.
  @Head([':name', ':name/:id'])
  head() {
    throw new BadRequestException('Body must be a JSON object');
  }

  @Get()
  index(@Res() res: Response) {
    sendText(res, 200, indexPage(this.db.data));
  }

  @Get(':name')
  list(@Param('name') name: string, @Req() req: Request, @Res() res: Response) {
    ResourcesController.found(res, this.resources.find(name, listParams(req.url)));
  }

  @Get(':name/:id')
  item(@Param('name') name: string, @Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    ResourcesController.found(res, this.resources.findById(name, id, queryOf(req.url)['_embed']));
  }

  @Post(':name')
  async create(@Param('name') name: string, @Body() body: unknown, @Res() res: Response) {
    ResourcesController.found(res, await this.resources.create(name, ResourcesController.body(body)), 201);
  }

  @Put(':name')
  async replace(@Param('name') name: string, @Body() body: unknown, @Res() res: Response) {
    ResourcesController.found(res, await this.resources.replace(name, ResourcesController.body(body), false));
  }

  @Patch(':name')
  async merge(@Param('name') name: string, @Body() body: unknown, @Res() res: Response) {
    ResourcesController.found(res, await this.resources.replace(name, ResourcesController.body(body), true));
  }

  @Put(':name/:id')
  async replaceById(@Param('name') name: string, @Param('id') id: string, @Body() body: unknown, @Res() res: Response) {
    ResourcesController.found(res, await this.resources.replaceById(name, id, ResourcesController.body(body), false));
  }

  @Patch(':name/:id')
  async mergeById(@Param('name') name: string, @Param('id') id: string, @Body() body: unknown, @Res() res: Response) {
    ResourcesController.found(res, await this.resources.replaceById(name, id, ResourcesController.body(body), true));
  }

  @Delete(':name/:id')
  async remove(@Param('name') name: string, @Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    ResourcesController.found(res, await this.resources.remove(name, id, queryOf(req.url)['_dependent']));
  }

  // Everything else under a resource name is a JSON 404; outside of one (POST /) a plain-text one.
  @All('{*rest}')
  notFound(@Req() req: Request, @Res() res: Response) {
    if (req.path !== '/') throw new NotFoundException();
    res.writeHead(404).end('Not Found');
  }
}
