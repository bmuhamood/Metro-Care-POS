from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Sum
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    AuditLog,
    Branch,
    BranchStock,
    Category,
    CreditSale,
    Customer,
    Expense,
    Product,
    Sale,
    StockMovement,
    StockRequest,
    Supplier,
    User,
)
from .permissions import IsAdminOnly
from .serializers import (
    AuditLogSerializer,
    BranchSerializer,
    BranchStockSerializer,
    CategorySerializer,
    CreditSaleSerializer,
    CustomerSerializer,
    ExpenseSerializer,
    ProductSerializer,
    SaleSerializer,
    StockMovementSerializer,
    StockRequestSerializer,
    SupplierSerializer,
    UserSerializer,
)


class BranchScopedMixin:
    branch_field = 'branch'

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        if getattr(user, 'role', None) == User.Role.ADMIN:
            return qs
        return qs.filter(**{f'{self.branch_field}_id': user.branch_id})


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.select_related('branch').all()
    serializer_class = UserSerializer
    permission_classes = [IsAdminOnly]
    search_fields = ('username', 'first_name', 'last_name', 'email')


class BranchViewSet(viewsets.ModelViewSet):
    queryset = Branch.objects.all()
    serializer_class = BranchSerializer
    permission_classes = [IsAdminOnly]


class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    search_fields = ('name',)


class SupplierViewSet(viewsets.ModelViewSet):
    queryset = Supplier.objects.all()
    serializer_class = SupplierSerializer
    search_fields = ('name', 'phone', 'email')


class ProductViewSet(viewsets.ModelViewSet):
    queryset = Product.objects.select_related('category', 'supplier').all()
    serializer_class = ProductSerializer
    search_fields = ('name', 'sku', 'barcode')
    filterset_fields = ('category', 'supplier', 'is_active')


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    search_fields = ('name', 'phone', 'email')


class BranchStockViewSet(BranchScopedMixin, viewsets.ModelViewSet):
    queryset = BranchStock.objects.select_related('product', 'branch').all()
    serializer_class = BranchStockSerializer
    filterset_fields = ('branch', 'product')
    search_fields = ('product__name', 'product__sku', 'product__barcode')


class SaleViewSet(BranchScopedMixin, viewsets.ModelViewSet):
    queryset = Sale.objects.select_related('branch', 'cashier', 'customer').prefetch_related('items').all().order_by('-created_at')
    serializer_class = SaleSerializer
    filterset_fields = ('branch', 'payment_method', 'customer')
    search_fields = ('invoice_number', 'customer__name')


class CreditSaleViewSet(BranchScopedMixin, viewsets.ModelViewSet):
    queryset = CreditSale.objects.select_related('sale', 'customer', 'branch').all().order_by('-created_at')
    serializer_class = CreditSaleSerializer
    filterset_fields = ('branch', 'customer', 'status')
    search_fields = ('customer__name', 'sale__invoice_number')

    @action(detail=True, methods=['post'])
    def pay(self, request, pk=None):
        amount = Decimal(str(request.data.get('amount', '0')))
        if amount <= 0:
            return Response({'detail': 'Amount must be greater than zero.'}, status=status.HTTP_400_BAD_REQUEST)
        credit = self.get_object()
        credit.amount_paid += amount
        credit.balance = max(Decimal('0'), credit.total_amount - credit.amount_paid)
        credit.status = CreditSale.Status.PAID if credit.balance <= 0 else CreditSale.Status.PARTIAL
        credit.save()
        return Response(self.get_serializer(credit).data)


class ExpenseViewSet(BranchScopedMixin, viewsets.ModelViewSet):
    queryset = Expense.objects.select_related('branch', 'recorded_by').all().order_by('-date')
    serializer_class = ExpenseSerializer
    filterset_fields = ('branch', 'category', 'date')
    search_fields = ('description', 'category')


class StockRequestViewSet(BranchScopedMixin, viewsets.ModelViewSet):
    queryset = StockRequest.objects.select_related('branch', 'requested_by', 'approved_by').prefetch_related('items').all().order_by('-created_at')
    serializer_class = StockRequestSerializer
    filterset_fields = ('branch', 'status', 'stock_type')

    @action(detail=True, methods=['post'], permission_classes=[IsAdminOnly])
    def approve(self, request, pk=None):
        obj = self.get_object()
        obj.status = StockRequest.Status.APPROVED
        obj.approved_by = request.user
        obj.approved_at = timezone.now()
        obj.save()
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=['post'], permission_classes=[IsAdminOnly])
    def reject(self, request, pk=None):
        obj = self.get_object()
        obj.status = StockRequest.Status.REJECTED
        obj.rejection_reason = request.data.get('reason', '')
        obj.approved_by = request.user
        obj.save()
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=['post'], permission_classes=[IsAdminOnly])
    def complete(self, request, pk=None):
        obj = self.get_object()
        if obj.status != StockRequest.Status.APPROVED:
            return Response({'detail': 'Only approved requests can be completed.'}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            for item in obj.items.select_related('product'):
                qty = item.approved_quantity or item.requested_quantity
                stock, _ = BranchStock.objects.select_for_update().get_or_create(product=item.product, branch=obj.branch)
                previous = stock.quantity
                stock.quantity += qty
                stock.save()
                StockMovement.objects.create(
                    product=item.product,
                    branch=obj.branch,
                    movement_type=StockMovement.Type.ADD,
                    quantity=qty,
                    previous_stock=previous,
                    new_stock=stock.quantity,
                    reason=f'HQ approved request {obj.request_number}',
                    user=request.user,
                )
            obj.status = StockRequest.Status.COMPLETED
            obj.save()
        return Response(self.get_serializer(obj).data)


class StockMovementViewSet(BranchScopedMixin, viewsets.ReadOnlyModelViewSet):
    queryset = StockMovement.objects.select_related('product', 'branch', 'user').all().order_by('-created_at')
    serializer_class = StockMovementSerializer
    filterset_fields = ('branch', 'product', 'movement_type')


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditLog.objects.select_related('user', 'branch').all().order_by('-created_at')
    serializer_class = AuditLogSerializer
    permission_classes = [IsAdminOnly]


class ReportViewSet(viewsets.ViewSet):
    permission_classes = [IsAdminOnly]

    def list(self, request):
        branch_id = request.query_params.get('branch')
        sales = Sale.objects.filter(is_returned=False)
        expenses = Expense.objects.all()
        credits = CreditSale.objects.all()
        if branch_id:
            sales = sales.filter(branch_id=branch_id)
            expenses = expenses.filter(branch_id=branch_id)
            credits = credits.filter(branch_id=branch_id)
        return Response({
            'sales_total': sales.aggregate(total=Sum('total_amount'))['total'] or 0,
            'profit_total': sales.aggregate(total=Sum('profit'))['total'] or 0,
            'expense_total': expenses.aggregate(total=Sum('amount'))['total'] or 0,
            'credit_total': credits.aggregate(total=Sum('total_amount'))['total'] or 0,
            'credit_outstanding': credits.aggregate(total=Sum('balance'))['total'] or 0,
            'payment_breakdown': sales.values('payment_method').annotate(total=Sum('amount_paid'), count=Count('id')),
        })


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        current_password = request.data.get('current_password')
        new_password = request.data.get('new_password')
        if not current_password or not new_password:
            return Response({'detail': 'Current password and new password are required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not request.user.check_password(current_password):
            return Response({'detail': 'Current password is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)
        request.user.set_password(new_password)
        request.user.force_password_change = False
        request.user.save()
        return Response({'detail': 'Password changed successfully.'})