<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;

class PostController extends Controller
{
    public function index()
    {
        return [['id' => 1, 'title' => 'Hello']];
    }

    public function store(Request $request)
    {
        return response()->json(['id' => 2, 'title' => $request->input('title')], 201);
    }
}
