from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    AuditLogViewSet,
    BranchStockViewSet,
    BranchViewSet,
    CategoryViewSet,
    ChangePasswordView,
    CreditSaleViewSet,
    CustomerViewSet,
    ExpenseViewSet,
    MeView,
    ProductViewSet,
    ReportViewSet,
    SaleViewSet,
    StockMovementViewSet,
    StockRequestViewSet,
    SupplierViewSet,
    UserViewSet,
)

router = DefaultRouter()
router.register('users', UserViewSet)
router.register('branches', BranchViewSet)
router.register('categories', CategoryViewSet)
router.register('suppliers', SupplierViewSet)
router.register('products', ProductViewSet)
router.register('customers', CustomerViewSet)
router.register('branch-stock', BranchStockViewSet)
router.register('sales', SaleViewSet)
router.register('credit-sales', CreditSaleViewSet)
router.register('expenses', ExpenseViewSet)
router.register('stock-requests', StockRequestViewSet)
router.register('stock-movements', StockMovementViewSet)
router.register('audit-logs', AuditLogViewSet)
router.register('reports', ReportViewSet, basename='reports')

urlpatterns = router.urls
urlpatterns += [
    path('me/', MeView.as_view(), name='me'),
    path('change-password/', ChangePasswordView.as_view(), name='change-password'),
]