from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register(r"accounts", views.AccountViewSet, basename="account")

urlpatterns = [
    path("users/<int:pk>/", views.user_detail),
    path("me/", views.MeView.as_view()),
    path("", include(router.urls)),
]
