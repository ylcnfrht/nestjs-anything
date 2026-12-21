from django.http import JsonResponse
from django.views import View
from rest_framework import viewsets
from rest_framework.response import Response


def user_detail(request, pk):
    if pk != 1:
        return JsonResponse({"error": "not found"}, status=404)
    return JsonResponse({"id": pk, "name": "Ada"})


class MeView(View):
    def get(self, request):
        return JsonResponse({"id": 1})


class AccountViewSet(viewsets.ViewSet):
    ACCOUNTS = [{"id": 1, "owner": "Ada"}]

    def list(self, request):
        return Response(self.ACCOUNTS)

    def retrieve(self, request, pk=None):
        return Response(self.ACCOUNTS[0]) if pk == "1" else Response({"detail": "Not found."}, status=404)
